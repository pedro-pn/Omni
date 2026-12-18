package main

import (
	"strings"

	"github.com/polymorfa/hypermeow/types"
)

// Ligação recebida atendida em outro aparelho da mesma conta (o celular, o WhatsApp Web/Desktop)
// enquanto tocava no Omni (18/12/2026). Antes, o Omni registrava como perdida e mandava o aviso de
// chamada perdida. O WhatsApp avisa os outros aparelhos de duas formas, e o serviço de voz atende as
// duas: o <terminate> com o motivo (accepted_elsewhere) e o <accept> vindo de um aparelho da própria
// conta. Em nenhuma delas o Omni recusa ou desliga: a conversa segue no aparelho que atendeu.
const (
	motivoAtendidaEmOutroAparelho = "atendida_em_outro_aparelho"
	motivoEncerradaPeloWhatsApp   = "encerrada_pelo_whatsapp"
)

// motivoDoFim traduz o motivo que o motor de chamadas recebeu do WhatsApp (terminate reason,
// "rejected", "hangup", "server:<código>"…) para o motivo que o Omni guarda. Só o atendimento em
// outro aparelho ganha motivo próprio; o resto continua "encerrada pelo WhatsApp".
func motivoDoFim(doWhatsApp string) string {
	m := strings.ToLower(doWhatsApp)
	if strings.Contains(m, "elsewhere") && strings.Contains(m, "accept") {
		return motivoAtendidaEmOutroAparelho
	}
	return motivoEncerradaPeloWhatsApp
}

// aceiteDeOutroAparelhoMeu: o <accept> veio de outro aparelho da conta da linha (pelo telefone ou
// pelo @lid), não do contato nem do próprio Omni. Sem o número do aparelho do Omni (0 é sempre o
// celular principal, nunca um aparelho conectado), qualquer aparelho da conta conta.
func aceiteDeOutroAparelhoMeu(telefone, lid, de types.JID) bool {
	if de.User == "" {
		return false
	}
	minha := (telefone.User != "" && de.User == telefone.User && de.Server == types.DefaultUserServer) ||
		(lid.User != "" && de.User == lid.User && de.Server == types.HiddenUserServer)
	return minha && (telefone.Device == 0 || de.Device != telefone.Device)
}

// atendidaEmOutroAparelho encerra no Omni a ligação recebida que outro aparelho da conta atendeu.
// Só a que ainda toca aqui (a pessoa não atendeu no Omni); não manda recusa nem fim ao WhatsApp.
func (a *app) atendidaEmOutroAparelho(callID string) {
	a.opMu.Lock()
	defer a.opMu.Unlock()
	a.mu.Lock()
	s := a.current
	tocando := s != nil && callID != "" && s.info.ProviderID == callID && s.info.Direction == "entrada" &&
		!s.accepted && s.info.StartedAt == nil && !s.ending
	a.mu.Unlock()
	if tocando {
		diag("ligação atendida em outro aparelho da conta")
		a.finish(s, motivoAtendidaEmOutroAparelho)
	}
}
