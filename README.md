# Pet Shop Quilate

Aplicativo privado de operação para o proprietário do pet shop. O app Expo fica na raiz do projeto; a API Express e o MongoDB ficam em `backend/`. A HomeScreen abre diretamente e carrega agendamentos primeiro, disponibilidade em segundo plano e tutores quando uma tela precisa deles.

## Configuração local

Instale as dependências da raiz e do backend:

```powershell
npm install
npm install --prefix backend
```

Configure os arquivos de ambiente:

```powershell
Copy-Item .env.example .env
Copy-Item backend/.env.example backend/.env
```

Na raiz, defina `EXPO_PUBLIC_API_URL` para a URL acessível pelo dispositivo e `EXPO_PUBLIC_APP_ACCESS_KEY` com a mesma chave configurada no backend. No backend, configure:

- `MONGODB_URI`: URI de conexão do MongoDB Atlas.
- `MONGODB_DB`: nome obrigatório do banco acadêmico (`Agenda_Acadêmico`). O backend não usa um banco padrão quando essa variável está ausente.
- `APP_ACCESS_KEY`: chave aleatória com pelo menos 32 caracteres.
- `APP_OWNER_EMAIL`: e-mail da conta de proprietário já existente na coleção `owners`.
- `CORS_ORIGINS`: origens web permitidas, separadas por vírgulas.

Gere uma chave compartilhada localmente com:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Use o mesmo valor em `APP_ACCESS_KEY` e `EXPO_PUBLIC_APP_ACCESS_KEY`. O prefixo `EXPO_PUBLIC_` significa que a chave será incluída no bundle do app e poderá ser extraída do aplicativo distribuído. Ela reduz chamadas casuais e protege as rotas contra acesso sem a chave, mas não equivale a autenticação forte. Para um limite de segurança maior, coloque a API atrás de um gateway com autenticação/atestado de dispositivo ou restrinja o acesso na infraestrutura. Não registre nem inclua o valor da chave em mensagens de erro.

O `APP_OWNER_EMAIL` é resolvido no servidor e vincula todas as operações ao ID MongoDB dessa conta. O cliente não escolhe nem envia o identificador do proprietário. A conta precisa existir antes de iniciar a API; esse modo não inclui criação de contas. Mantenha os `.env` locais fora do Git.

### URL da API

- Navegador no mesmo computador: `http://localhost:4000`.
- Emulador Android: `http://10.0.2.2:4000`.
- Celular físico: IP da máquina na rede local, por exemplo `http://192.168.1.20:4000`.
- Produção: use HTTPS e configure o domínio do app em `CORS_ORIGINS`.

Inicie a API e o app em terminais separados:

```powershell
npm run backend:dev
npm run web
```

## API

Todas as rotas sob `/api` que acessam dados exigem o cabeçalho `X-App-Key`. `/health` permanece público e responde apenas com estado e nome do serviço.

| Método | Rota | Uso |
| --- | --- | --- |
| `GET` | `/api/appointments` | Lista agendamentos. |
| `POST` | `/api/appointments` | Cria agendamento e associa ou cria cliente, pet e serviço. |
| `PUT` | `/api/appointments/:id` | Edita um agendamento. |
| `PATCH` | `/api/appointments/:id/reschedule` | Altera data e horário. |
| `DELETE` | `/api/appointments/:id` | Exclui um agendamento. |
| `GET` | `/api/customers` | Lista tutores e pets. |
| `POST` | `/api/customers` | Cadastra tutor e pets. |
| `PUT` | `/api/customers/:id` | Edita tutor e pets. |
| `DELETE` | `/api/customers/:id` | Exclui tutor e pets. |
| `GET` | `/api/pets` | Lista pets. |
| `GET` | `/api/services` | Lista serviços ativos. |
| `GET` | `/api/availability-blocks` | Lista bloqueios da agenda. |
| `POST` | `/api/availability-blocks` | Cria ou atualiza bloqueio. |
| `DELETE` | `/api/availability-blocks/:id` | Remove bloqueio. |

Os índices únicos por proprietário, data e horário impedem agendamentos duplicados; os bloqueios também têm índice único por proprietário, data e horário. Índices de tutor e pet apoiam as listagens ordenadas por nome.

## Produção no Render e builds EAS

`render.yaml` cria o serviço da API em `backend/`. Configure `MONGODB_URI`, `APP_ACCESS_KEY`, `APP_OWNER_EMAIL` e `CORS_ORIGINS` no Render. O endpoint `/health` é usado na verificação de disponibilidade. Restrinja a rede do MongoDB às origens necessárias.

Configure `EXPO_PUBLIC_API_URL` e `EXPO_PUBLIC_APP_ACCESS_KEY` no ambiente EAS usado para criar o app. Como essa chave vai dentro do cliente, trate-a como identificador compartilhado extraível, não como segredo de usuário.

## Verificação

```powershell
npm run backend:typecheck
npm run backend:build
npx tsc --noEmit
npx expo lint
```
# agenda-pet-academico
