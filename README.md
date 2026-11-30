# Pôster A4

Divida uma imagem PNG ou JPG em folhas A4 e baixe o pôster em PDF. Escolha a grade, a orientação, as margens, a sobreposição e a escala da imagem. A orientação automática compara as áreas montadas em retrato e paisagem com a proporção da imagem. Também é possível selecionar a orientação manualmente. A prévia mostra o pôster completo e cada folha. O aplicativo processa as imagens no navegador.

Para imprimir, use papel A4 e selecione **Tamanho real (100%)**. Com as marcas de corte ativadas, cada folha mostra linhas tracejadas com ícones de tesoura nas bordas a cortar e identifica as abas de colagem. Corte a margem superior e a esquerda de todas as folhas. Preserve a aba da direita ou de baixo quando houver uma folha impressa na posição vizinha correspondente. Corte as demais bordas pelas linhas tracejadas.

Monte da esquerda para a direita e de cima para baixo. Cole cada folha por cima das abas à sua esquerda e acima dela. Se houver sobreposição, alinhe a imagem repetida antes de colar.

A opção **Excluir folhas em branco** vem ativada e omite as folhas que só têm áreas brancas, quase brancas ou transparentes. Desmarque a opção para incluir todas as folhas da grade. A numeração segue a posição na grade original.

## Desenvolvimento local

Com Node.js 22 ou superior, execute:

```sh
npm ci
npm run dev
```

Abra o endereço local indicado pelo Wrangler.

## Testes

`npm test` verifica a leitura de dimensões, a orientação, a divisão em folhas e as guias de corte e colagem.

Para testar a exportação com o controle de escala móvel e a validação de imagens no Chromium, instale o navegador do Playwright uma vez e rode a suíte de navegador.

```sh
npx playwright install chromium
npm run test:browser
```

A suíte serve o build localmente. Para usar um Chromium já instalado, defina `POSTER_TEST_CHROMIUM_PATH` com o caminho do executável.

## Publicação pelo GitHub

O Worker `poster` usa Cloudflare Workers Static Assets. Configure Workers Builds com o repositório `wiltonramon/poster` e a branch de produção `main`.

| Campo | Valor |
| --- | --- |
| Nome do Worker | `poster` |
| Diretório raiz | Raiz do repositório |
| Comando de build | `npm run build` |
| Comando de deploy | `npx wrangler deploy` |
| Branch de produção | `main` |

O build separa a interface do código de exportação. A geração roda em um Web Worker quando o navegador oferece suporte a `OffscreenCanvas`. JPEGs compatíveis, sem recorte, entram no PDF com a compressão original e com os metadados removidos. O Wrangler publica a pasta `public`. Commits na branch de produção acionam o próximo deploy pelo Workers Builds.
