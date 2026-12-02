# Agenda Pet Acad?mico

Aplicativo acad?mico de agenda para demonstra??o de cadastro de tutores, pets, servi?os e agendamentos. Os dados preparados para a apresenta??o s?o fict?cios e ficam no banco `Agenda_Acad?mico`.

## Requisitos

- Node.js 24.
- Acesso ao reposit?rio acad?mico.
- Para executar a API localmente, acesso ao MongoDB Atlas acad?mico e ao propriet?rio acad?mico j? cadastrado.

## Instala??o e configura??o local

Na raiz do projeto, instale as depend?ncias do app e da API:

```powershell
npm ci
npm ci --prefix backend
Copy-Item .env.example .env
Copy-Item backend/.env.example backend/.env
```

Configure `backend/.env` com a URI do cluster acad?mico, o banco `Agenda_Acad?mico`, o `APP_OWNER_EMAIL` j? cadastrado e uma `APP_ACCESS_KEY` forte. Configure `.env` com a URL da API e copie para `EXPO_PUBLIC_APP_ACCESS_KEY` o mesmo valor de `APP_ACCESS_KEY`.

`EXPO_PUBLIC_APP_ACCESS_KEY` ? incorporada ao aplicativo e pode ser extra?da do APK. Ela funciona como uma barreira compartilhada para as rotas, n?o como senha de uma conta individual.

## Executar

Inicie a API e o app em terminais separados:

```powershell
npm run backend:dev
npm start
```

A API acad?mica publicada ? `https://agenda-pet-academico.onrender.com`. `/health` ? p?blico; as rotas de dados usam o cabe?alho `X-App-Key`, preenchido pelo cliente a partir da vari?vel de ambiente.

## Dados fict?cios

O seed verifica o host acad?mico, o banco e a exist?ncia do propriet?rio antes de inserir dados. Ele ? idempotente, mant?m documentos existentes e n?o envia notifica??es:

```powershell
npm --prefix backend run seed:academic
```

Ele prepara tutores, pets e agendamentos fict?cios para a demonstra??o. N?o execute com um arquivo `backend/.env` apontando para outro cluster.

## Verifica??es

```powershell
npm run backend:typecheck
npm run backend:build
node_modules/.bin/tsc.cmd --noEmit
```

## APK acad?mico pelo EAS

No projeto EAS acad?mico, configure no ambiente `preview` as vari?veis `EXPO_PUBLIC_API_URL` e `EXPO_PUBLIC_APP_ACCESS_KEY`. Use a URL acima e a chave acad?mica correspondente ? configurada no backend. A vari?vel com prefixo `EXPO_PUBLIC_` ser? embutida no cliente.

O perfil `preview` est? configurado para gerar APK instal?vel. Depois de vincular o novo projeto EAS e configurar suas vari?veis, gere o APK com:

```powershell
npx eas-cli@latest build --platform android --profile preview
```

As notifica??es locais e atualiza??es em tempo real fazem parte do app. A entrega de notifica??es push depende de credenciais Android pr?prias do projeto acad?mico no Expo; n?o reutilize credenciais de outro aplicativo.
