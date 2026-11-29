# Pôster A4

Divida uma imagem PNG ou JPG em folhas A4 e baixe o pôster em PDF. Escolha a grade, a orientação, as margens, a sobreposição e a escala da imagem. A prévia mostra o pôster completo e cada folha. O aplicativo processa as imagens no navegador.

Para imprimir, use papel A4 e selecione **Tamanho real (100%)**. Com as marcas de corte ativadas, cada folha indica as bordas a cortar e as abas a preservar. Corte a margem superior e a esquerda de todas as folhas. Corte a margem direita na última coluna e a inferior na última linha. As demais bordas direitas e inferiores servem como abas de colagem.

Monte da esquerda para a direita e de cima para baixo. Cole cada folha por cima das abas à sua esquerda e acima dela. Se houver sobreposição, alinhe a imagem repetida antes de colar.

## Desenvolvimento local

Com Node.js 22 ou superior, execute:

```sh
npm ci
npm run dev
```

Abra o endereço local indicado pelo Wrangler.

## Publicação pelo GitHub

O Worker `poster` usa Cloudflare Workers Static Assets. Configure Workers Builds com o repositório `wiltonramon/poster` e a branch de produção `main`.

| Campo | Valor |
| --- | --- |
| Nome do Worker | `poster` |
| Diretório raiz | Raiz do repositório |
| Comando de build | `npm run build` |
| Comando de deploy | `npx wrangler deploy` |
| Branch de produção | `main` |

O build empacota a biblioteca de PDF com o aplicativo. O Wrangler publica a pasta `public`. Commits na branch de produção acionam o próximo deploy pelo Workers Builds.
