package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/polymorfa/hypermeow/types"
)

// A tela do Omni recebe o motivo das recusas conhecidas; erro do motor ou da rede fica genérico.
func TestMensagemDaRecusa(t *testing.T) {
	if got := mensagemDaRecusa(erroDaTela("Conecte a linha antes de ligar.")); got != "Conecte a linha antes de ligar." {
		t.Fatalf("recusa conhecida: %q", got)
	}
	if got := mensagemDaRecusa(fmt.Errorf("ligar: %w", erroDaTela("Ative o microfone antes de ligar."))); got != "Ative o microfone antes de ligar." {
		t.Fatalf("recusa embrulhada: %q", got)
	}
	interno := mensagemDaRecusa(errors.New("dial tcp 10.0.0.1:443: connection refused"))
	if strings.Contains(interno, "10.0.0.1") || !strings.HasPrefix(interno, "Não foi possível concluir a ação") {
		t.Fatalf("erro interno vazou: %q", interno)
	}
}

// Ligar sem a linha conectada: o controle responde 409 com o motivo, não a mensagem genérica.
func TestControleDevolveOMotivoDaRecusa(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	webhook := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(200) }))
	defer webhook.Close()
	cfg := config{native: true, mode: "simulado", dataDir: t.TempDir(), omniOrigin: "http://localhost:3001", omniKey: strings.Repeat("k", 64), omniEvents: webhook.URL, retention: time.Hour, maxDuration: time.Minute}
	manager := newNativeManager(ctx, cfg)
	defer manager.close()
	server := httptest.NewServer(manager.handler())
	defer server.Close()
	data, _ := json.Marshal(map[string]any{"numberId": "33333333-1111-4111-8111-111111111111", "ownerId": "33333333-2222-4111-8111-111111111111", "phone": "5511987654323", "action": "dial", "peer": "5511999990000"})
	req, _ := http.NewRequest("POST", server.URL+"/internal/control", bytes.NewReader(data))
	req.Header.Set("Authorization", "Bearer "+cfg.omniKey)
	response, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	var body map[string]string
	_ = json.NewDecoder(response.Body).Decode(&body)
	if response.StatusCode != 409 || body["error"] != "Conecte a linha antes de ligar." {
		t.Fatalf("recusa: %d %q", response.StatusCode, body["error"])
	}
}

// Aparelho hospedado pela Meta (aparelho 99 em hosted.lid) fica fora da ligação: a ponte recusava
// preparar a sessão dele e a ligação inteira caía antes de tocar (04/12/2026).
func TestDispositivosSemAparelhoHospedado(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		ws, err := websocket.Accept(w, request, nil)
		if err != nil {
			return
		}
		defer ws.CloseNow()
		for {
			_, data, err := ws.Read(request.Context())
			if err != nil {
				return
			}
			var m relayMessage
			_ = json.Unmarshal(data, &m)
			result := json.RawMessage(`{"jids":["123456789012345@lid","123456789012345:2@lid","123456789012345:99@hosted.lid","5511999990000:99@hosted"]}`)
			response, _ := json.Marshal(relayMessage{ID: m.ID, Result: result})
			_ = ws.Write(request.Context(), websocket.MessageText, response)
		}
	}))
	defer server.Close()
	r, err := openShadowRelay(context.Background(), strings.Replace(server.URL, "http", "ws", 1), "fixture")
	if err != nil {
		t.Fatal(err)
	}
	defer r.close()
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	jids, err := r.GetUserDevices(ctx, []types.JID{types.NewJID("123456789012345", types.HiddenUserServer)})
	if err != nil {
		t.Fatal(err)
	}
	got := jidStrings(jids)
	if len(got) != 2 || got[0] != "123456789012345@lid" || got[1] != "123456789012345:2@lid" {
		t.Fatalf("aparelhos: %v", got)
	}
}
