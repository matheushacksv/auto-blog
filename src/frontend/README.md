# Nuxt Minimal Starter

Look at the [Nuxt documentation](https://nuxt.com/docs/getting-started/introduction) to learn more.

## Setup

Make sure to install dependencies:

```bash
# npm
npm install

# pnpm
pnpm install

# yarn
yarn install

# bun
bun install
```

## Development Server

Start the development server on `http://localhost:3000`:

```bash
# npm
npm run dev

# pnpm
pnpm dev

# yarn
yarn dev

# bun
bun run dev
```

## Production

Build the application for production:

```bash
# npm
npm run build

# pnpm
pnpm build

# yarn
yarn build

# bun
bun run build
```

Locally preview production build:

```bash
# npm
npm run preview

# pnpm
pnpm preview

# yarn
yarn preview

# bun
bun run preview
```

Check out the [deployment documentation](https://nuxt.com/docs/getting-started/deployment) for more information.

## Admin: agentes de IA

Telas em `/admin/chaves`, `/admin/agentes` (lista, `novo`, `[id]`) e `/admin/execucoes`.

- `utils/cron.ts`: construtor/parser de cron (5 campos, America/Sao_Paulo), descrição em português, próximas execuções e intervalo mínimo de 1 h.
- `utils/agents.ts`: padrões de id de modelo (espelho do backend), conversão datetime-local <-> ISO e tradução das mensagens de validação.
- `execucoes` atualiza a cada 5 s enquanto houver execução pendente/rodando e pausa com a aba escondida.
