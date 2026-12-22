# Vídeos

Player pessoal de séries, filmes, cursos e vídeos que roda inteiro no navegador. Os arquivos ficam nas suas pastas do Google Drive ou numa pasta do seu computador; o site é só código estático, sem servidor próprio.

- Várias fontes ao mesmo tempo: pastas do Drive (navegando ou colando o link, inclusive pastas compartilhadas com você) e pastas do computador (Chrome/Edge). Cada fonte pode ter um apelido; obras com o mesmo nome em fontes diferentes mostram de onde vêm.
- Organização pelas pastas: na raiz de uma fonte, subpastas chamadas “Séries”, “Filmes”, “Cursos” ou “Vídeos” separam as categorias. Cada pasta dentro delas é uma obra; subpastas da obra viram temporadas ou módulos (até 3 níveis). Nomes só com número viram “Episódio 5”, “Temporada 2”, “Aula 3”, “Módulo 1”, e a ordem é numérica (1, 2, 10).
- Capa: `poster`, `capa`, `cover` ou `folder` (.jpg/.png/.webp) na pasta da obra; senão a miniatura do Drive ou um quadro do próprio vídeo.
- Legendas `.srt` e `.vtt` com o mesmo nome do vídeo (`Episodio 01.srt`, `Filme.pt-BR.srt`).
- Continua de onde parou, marca episódios assistidos (90% ou mais), próximo episódio automático, “Pular abertura” por série, velocidade de 0,5x a 2x, favoritos e “Assistido”.
- Vídeos do Drive tocam por streaming (é possível avançar sem baixar tudo) através de um service worker que acrescenta a autorização aos pedidos.
- O progresso fica no seu próprio Drive, na pasta oculta de dados do app (`estado-video.json`), e acompanha você entre celular e computador.

Teclas: espaço pausa · ← → 10 s · F tela cheia · N/P próximo/anterior · `<` `>` velocidade · S pula a abertura.

## Usar com a sua conta

O ID de cliente OAuth deste repositório só funciona no endereço do dono e está restrito a contas autorizadas. Para publicar a sua cópia, crie o seu próprio app no Google:

1. No [Google Cloud Console](https://console.cloud.google.com/), crie um projeto e ative a **Google Drive API**.
2. Em **Google Auth Platform → Branding**, preencha o nome do app e o seu e-mail.
3. Em **Público-alvo**, escolha **Externo**, deixe em **Testando** e adicione o seu e-mail em **Usuários de teste**. Só as contas dessa lista conseguem entrar.
4. Em **Acesso a dados**, adicione os escopos `.../auth/drive.readonly` e `.../auth/drive.appdata`.
5. Em **Clientes**, crie um cliente do tipo **Aplicativo da Web** e, em **Origens JavaScript autorizadas**, coloque o endereço onde o site vai ficar (ex.: `https://seu-usuario.github.io`). Não precisa de URI de redirecionamento nem de chave secreta.
6. Troque o valor de `CLIENT_ID` no início de [`js/nucleo.js`](js/nucleo.js) pelo ID do seu cliente.
7. Publique o repositório no GitHub Pages (Settings → Pages → branch `main`, pasta raiz).

Nunca coloque a chave secreta do cliente no site; o login usa só o ID, que é público.

## Testar no computador

```
node servir-local.js
```

Abre em `http://localhost:8080`. Para entrar com o Google nesse endereço, adicione `http://localhost:8080` às origens autorizadas do seu cliente enquanto estiver testando. Pastas do computador funcionam sem login.
