package main

import (
	"sync/atomic"
	"testing"

	"github.com/polymorfa/hypermeow/types"
)

// Ligação de teste: guarda o fim que o app entregou e conta recusas e desligamentos.
type ligacaoDeTeste struct {
	id                  string
	recusas, desligadas atomic.Int32
	fim                 func(string)
}

func (l *ligacaoDeTeste) ID() string                                            { return l.id }
func (l *ligacaoDeTeste) Peer() string                                          { return "5511999990000" }
func (l *ligacaoDeTeste) Video() bool                                           { return false }
func (l *ligacaoDeTeste) Group() bool                                           { return false }
func (l *ligacaoDeTeste) Bind(_ *audioBridge, _ func(string), fim func(string)) { l.fim = fim }
func (l *ligacaoDeTeste) Answer() error                                         { return nil }
func (l *ligacaoDeTeste) Reject() error                                         { l.recusas.Add(1); return nil }
func (l *ligacaoDeTeste) Hangup() error                                         { l.desligadas.Add(1); return nil }

func tocandoNoOmni(t *testing.T) (*app, *ligacaoDeTeste) {
	t.Helper()
	a := testApp(t)
	a.setConnection(connection{State: "conectado"})
	l := &ligacaoDeTeste{id: "3A5B7C9D11E2F4A6"}
	a.incoming(l)
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.current == nil || a.current.info.State != "recebendo" || a.current.info.ProviderID != l.id {
		t.Fatal("a ligação recebida não ficou tocando")
	}
	return a, l
}

func TestMotivoDoFimReconheceAtendidaEmOutroAparelho(t *testing.T) {
	for _, m := range []string{"accepted_elsewhere", "ACCEPTED_ELSEWHERE", "accept_elsewhere"} {
		if got := motivoDoFim(m); got != motivoAtendidaEmOutroAparelho {
			t.Fatalf("%q virou %q", m, got)
		}
	}
	for _, m := range []string{"", "timeout", "rejected", "hangup", "server:500", "rejected_elsewhere", "accepted"} {
		if got := motivoDoFim(m); got != motivoEncerradaPeloWhatsApp {
			t.Fatalf("%q virou %q", m, got)
		}
	}
}

func TestAceiteDeOutroAparelhoMeu(t *testing.T) {
	jid := func(s string) types.JID {
		j, err := types.ParseJID(s)
		if err != nil {
			t.Fatal(err)
		}
		return j
	}
	telefone, lid := jid("5511987654321:3@s.whatsapp.net"), jid("123456789012345:3@lid")
	casos := map[string]bool{
		"5511987654321@s.whatsapp.net":   true,  // o celular principal
		"123456789012345@lid":            true,  // o celular pelo @lid
		"123456789012345:7@lid":          true,  // o WhatsApp Web/Desktop da conta
		"5511987654321:3@s.whatsapp.net": false, // o próprio Omni
		"123456789012345:3@lid":          false, // o próprio Omni pelo @lid
		"5511987654322@s.whatsapp.net":   false, // o contato
		"987654321098765@lid":            false, // o contato pelo @lid
		"5511987654321@lid":              false, // telefone no servidor do @lid
	}
	for de, esperado := range casos {
		if got := aceiteDeOutroAparelhoMeu(telefone, lid, jid(de)); got != esperado {
			t.Fatalf("%s: %v, esperado %v", de, got, esperado)
		}
	}
	if aceiteDeOutroAparelhoMeu(telefone, lid, types.EmptyJID) {
		t.Fatal("aceite sem remetente contou")
	}
	// Sem o número do aparelho do Omni, qualquer aparelho da conta conta.
	if !aceiteDeOutroAparelhoMeu(jid("5511987654321@s.whatsapp.net"), types.EmptyJID, jid("5511987654321:3@s.whatsapp.net")) {
		t.Fatal("aparelho da conta não contou sem o número do aparelho do Omni")
	}
}

func TestAtendidaEmOutroAparelhoEncerraSemRecusarNemDesligar(t *testing.T) {
	a, l := tocandoNoOmni(t)
	a.atendidaEmOutroAparelho("OUTRALIGACAO")
	a.mu.Lock()
	continua := a.current != nil
	a.mu.Unlock()
	if !continua {
		t.Fatal("aceite de outra ligação encerrou a que tocava")
	}
	a.atendidaEmOutroAparelho(l.id)
	a.mu.Lock()
	if a.current != nil || len(a.records) != 1 {
		a.mu.Unlock()
		t.Fatal("a ligação continuou tocando no Omni")
	}
	r := a.records[0]
	a.mu.Unlock()
	if r.EndReason != motivoAtendidaEmOutroAparelho || r.StartedAt != nil || r.Direction != "entrada" {
		t.Fatalf("registro errado: motivo %q, início %v", r.EndReason, r.StartedAt)
	}
	if l.recusas.Load() != 0 || l.desligadas.Load() != 0 {
		t.Fatal("o Omni recusou ou desligou a ligação atendida no outro aparelho")
	}
	// O fim que o WhatsApp manda depois (a conversa no celular acabou) não cria outro registro.
	l.fim(motivoEncerradaPeloWhatsApp)
	a.mu.Lock()
	defer a.mu.Unlock()
	if len(a.records) != 1 || a.records[0].EndReason != motivoAtendidaEmOutroAparelho {
		t.Fatal("o fim posterior trocou o registro")
	}
}

func TestFimDoWhatsAppGuardaOMotivo(t *testing.T) {
	a, l := tocandoNoOmni(t)
	l.fim(motivoDoFim("accepted_elsewhere"))
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.current != nil || len(a.records) != 1 || a.records[0].EndReason != motivoAtendidaEmOutroAparelho {
		t.Fatal("o motivo do WhatsApp não chegou ao registro")
	}
}

func TestAtendidaNoOmniNaoEncerraPeloAceiteDeOutroAparelho(t *testing.T) {
	a, l := tocandoNoOmni(t)
	a.audioAttached = true
	a.mu.Lock()
	id := a.current.info.ID
	a.mu.Unlock()
	if err := a.answer(id, true); err != nil {
		t.Fatal(err)
	}
	a.atendidaEmOutroAparelho(l.id)
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.current == nil || a.current.info.ID != id {
		t.Fatal("aceite de outro aparelho derrubou a ligação atendida no Omni")
	}
}
