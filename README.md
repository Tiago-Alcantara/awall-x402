# AWall — x402 no lugar do 429

AWall é um gateway que troca o `429 Too Many Requests` por `402 Payment Required`.

Quando um agente de IA excede a cota gratuita de uma API, o rate limit tradicional
simplesmente nega o acesso: o cliente legítimo fica travado e o servidor continua
pagando a infraestrutura do tráfego abusivo. AWall transforma esse excedente em
receita. Em vez de bloquear, o gateway devolve um 402 com os termos de pagamento do
protocolo x402, e o agente volta a ser atendido assim que paga.

É um projeto **open source** ([MIT](LICENSE)): o gateway, o console, o scheme
`pix` e o agente de demonstração estão todos neste repositório.

O gateway atende dois perfis de cliente com a mesma resposta 402:

- **Agente autônomo (M2M)**: paga sozinho, em **USDC ou moeda nativa** em redes cripto,
  assinando a autorização x402 e repetindo a requisição. A taxa da transação é
  patrocinada pelo facilitator no playground; fora dele, o agente paga a própria taxa de rede.
  Nenhum humano envolvido.
- **Agente assistido**: há uma pessoa no circuito, e ela escolhe como pagar. O
  mesmo 402 abre uma página de checkout com os dois trilhos: **Pix**, com QR Code,
  ou **cripto**, pagando com a própria carteira na Stellar.

## Trilha

Hack Brasil 2026 — trilha *Pagamentos e finanças*.

## Documentação

| Documento | Conteúdo |
| --- | --- |
| [docs/01-visao-produto.md](docs/01-visao-produto.md) | Problema, proposta, métricas de impacto |
| [docs/02-arquitetura.md](docs/02-arquitetura.md) | Componentes, ciclo de vida da requisição, layout do repositório |
| [docs/03-protocolo.md](docs/03-protocolo.md) | Uso concreto do x402, headers, exemplos de payload |
| [docs/04-modelo-dados.md](docs/04-modelo-dados.md) | Esquema do banco, ledger de crédito, idempotência |
| [docs/05-roadmap.md](docs/05-roadmap.md) | Plano dia a dia até 30 de novembro e cortes de escopo |
| [docs/06-demo-e-pitch.md](docs/06-demo-e-pitch.md) | Roteiro do vídeo de 3 minutos e checklist de submissão |
| [specs/scheme_pix.md](specs/scheme_pix.md) | Especificação do scheme `pix` para x402 |
| [docs/07-producao.md](docs/07-producao.md) | Produção: AWall atrás de nginx/Traefik, ForwardAuth, estado e falhas |
| [docs/08-dashboard.md](docs/08-dashboard.md) | Console em Vite + React: telas, contrato de API, autenticação e fases |
| [docs/09-guia-avaliador.md](docs/09-guia-avaliador.md) | Guia do avaliador: o fluxo pago no playground público em dois caminhos |
| [deploy/README.md](deploy/README.md) | Stack de deploy: rodada local, host público com HTTPS, checklist |
| [AGENTS.md](AGENTS.md) | Regras para agentes de código: invariantes, fatos de rede, convenções |

## Rodando local

```
corepack enable pnpm
pnpm install
pnpm dev
```

O gateway sobe em `:8402` na frente da API de exemplo em `:8787`. O console sobe
em `:4179/console/` (a landing do projeto abre em `:4179/`) e a documentação técnica em
`:4180`, também acessível em `:4179/documentacao/`. A cota gratuita está em [awall.yaml](awall.yaml). Sem `DATABASE_URL`
o gateway usa um Postgres embutido, que some quando o processo sai.

Chave de demonstração: qualquer valor em `x-api-key` (o exemplo usa `demo`).

```
curl -H "x-api-key: demo" "http://localhost:8402/v1/search?q=camera"
```

Repita até a cota acabar: a resposta passa a ser `402 Payment Required`, com os
termos de pagamento no header `PAYMENT-REQUIRED` e repetidos no corpo. O fluxo
inteiro também roda de uma vez:

```
./scripts/demo.sh
```

Contra um deploy já de pé, `./scripts/playground.sh` faz o mesmo ciclo pela URL
pública: lê `AWALL_BASE_URL`, `AWALL_ADMIN_TOKEN` e `STELLAR_SECRET` do
ambiente, paga uma offer em XLM de testnet e acompanha uma offer no trilho Pix
assistido. `ABACATEPAY_API_KEY` é opcional: com uma chave da loja com os
escopos `TRANSPARENT:READ` e `TRANSPARENT:CREATE` o script prova que a
cobrança é de modo teste e simula a quitação; sem ela ele mostra o checkout e
espera, dentro de `PIX_WAIT_SECONDS`, que quem tem a chave da loja simule a
quitação — nunca pede um Pix de verdade.

O console do operador entra com usuário e senha em `http://localhost:4179/console/login`.
O primeiro usuário vem de um script, que lê a senha da entrada padrão:

```
DATABASE_URL=postgres://... pnpm --filter @awall/gateway create-user ada
```

O login precisa de um Postgres que persista: sem `DATABASE_URL` o banco
embutido some com o processo, e o usuário criado nele iria embora junto.

`AWALL_ADMIN_TOKEN` continua valendo em `Authorization: Bearer` para chamada de
linha de comando — é o que [scripts/demo.sh](scripts/demo.sh) usa. O checkout
público de uma offer é `http://localhost:4179/console/pay/<offerId>`.

## Stack de deploy

```
cd deploy
AWALL_ADMIN_TOKEN=local-token docker compose up -d --build
```

Sobe Postgres, a aplicação, o gateway, o console e o Caddy em `http://localhost`.
Com `AWALL_DOMAIN` apontando para um nome público, o Caddy emite e renova o
certificado sozinho e o mesmo comando serve HTTPS. O passo a passo e o checklist
estão em [deploy/README.md](deploy/README.md); exemplos de Traefik e Envoy estão
em `deploy/traefik` e `deploy/envoy`.

Este repositório **não tem demo pública** ainda: publicar depende de domínio e
conta de infraestrutura. Quando existir, a URL entra aqui.

## Playground público

O deploy público é o mesmo stack com a política de
[awall.playground.yaml](awall.playground.yaml): cota de 1 crédito a cada 60
segundos por identidade, trilho `exact` só em XLM e Pix em ambiente de teste,
plano de controle em somente leitura. O passo a passo de cinco minutos para
quem nunca viu o projeto — `x-api-key` nova, `200` dentro da cota, `402` com os
termos, pagamento em Pix assistido ou pelo agente local em XLM, e o que
conferir em cada aba do console — está em
[docs/09-guia-avaliador.md](docs/09-guia-avaliador.md). A URL pública entra no
guia quando o deploy existir.

## Licença

AWall é open source, sob a licença [MIT](LICENSE): use, estude, modifique e
contribua. Issues e pull requests são bem-vindos em
[github.com/veetin/awall-x402](https://github.com/veetin/awall-x402).
