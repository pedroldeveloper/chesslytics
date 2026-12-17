# ChessLytics

Versão do projeto: **1.1.0**.

Revisor independente de partidas públicas do Chess.com. A pessoa informa o nick; o projeto consulta a PubAPI, importa no máximo as 100 partidas públicas de xadrez mais recentes encontradas e analisa os movimentos localmente com Stockfish em Web Worker.

## Requisitos

- Navegador moderno de desktop (Chrome, Edge, Firefox ou Safari atualizado).
- Conexão com a internet para consultar a PubAPI do Chess.com e carregar `chess.js`.
- Python 3 para iniciar o servidor local.
- Windows PowerShell no Windows, ou `curl` no macOS/Linux, somente para reparar arquivos do motor caso sejam removidos.
- O projeto não usa conta, senha, token ou chave privada do Chess.com.

## Executar no Windows

1. Extraia o ZIP.
2. Abra a pasta do projeto.
3. Dê dois cliques em `run-local.bat`.
4. O iniciador valida os arquivos Stockfish 19.0.2 já incluídos. Se estiverem ausentes, tenta baixá-los para `vendor/stockfish`.
5. O navegador abrirá `http://127.0.0.1:8000`.
6. Mantenha a janela do terminal aberta enquanto utiliza o projeto.

Se o navegador não abrir automaticamente, acesse manualmente `http://127.0.0.1:8000`.

## Executar no macOS / Linux

No terminal, dentro da pasta do projeto:

```bash
chmod +x run-local.sh scripts/setup-engine.sh
./run-local.sh
```

O script valida (e, se necessário, baixa) o Stockfish local antes de iniciar o servidor. `local_server.py` entrega `.wasm` com o MIME `application/wasm`, exigido pelo carregamento otimizado do WebAssembly.

Para iniciar manualmente no macOS/Linux, execute primeiro `./scripts/setup-engine.sh` e depois `python3 local_server.py`. No Windows, execute `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/setup-engine.ps1` antes de iniciar o servidor.

Não abra `index.html` diretamente com `file://`: módulos JavaScript, IndexedDB e Web Workers precisam de um contexto HTTP local ou hospedado.

## Publicar

O projeto é estático e pode ser publicado no GitHub Pages, Netlify, Cloudflare Pages ou hospedagem equivalente. Os arquivos `vendor/stockfish/stockfish-19-lite-single.js` e `vendor/stockfish/stockfish-19-lite-single.wasm` já estão versionados e são carregados pela própria origem do site, inclusive em subdiretórios como `/chesslytics/`. O script de setup serve somente para preparar ou reparar uma cópia de desenvolvimento; ele não é executado no GitHub Pages. A aplicação consulta a PubAPI diretamente e carrega `chess.js` pela CDN jsDelivr. O motor não depende de uma CDN durante o uso.

O ZIP Stockfish fornecido contém um executável nativo universal para Windows x86-64 e o código-fonte correspondente, sem build WebAssembly ou worker de navegador. Esse executável não pode rodar no GitHub Pages. Para a versão web foi incluído o build real Stockfish.js 19.0.2 lite single-threaded, que corresponde à integração WASM já prevista pelo projeto. O pacote nativo fornecido não foi copiado para a publicação.

A hospedagem precisa permitir:

- módulos JavaScript;
- Web Workers;
- chamadas HTTPS para `api.chess.com`;
- disponibilização dos arquivos locais `vendor/stockfish/stockfish-19-lite-single.js` e `vendor/stockfish/stockfish-19-lite-single.wasm`.

Se o navegador ou a política de uma hospedagem bloquear CORS para a PubAPI, uma hospedagem estática não consegue contornar isso sozinha. Nesse caso, seria necessário acrescentar um proxy/backend próprio. Não há proxy oculto neste pacote.

## Arquitetura

```text
index.html + styles.css
        |
        v
      app.js -----------------------> IndexedDB
        |                                  |
        +--> src/chess-api.js             +-- cache das partidas/análises
        |       |
        |       +--> Chess.com PubAPI
        |
        +--> src/pgn.js --> chess.js (CDN)
        |
        +--> src/accuracy.js
        |
        +--> src/engine-client.js
                 |
                 v
          vendor/stockfish/stockfish-19-lite-single.js
                 |
                 v
          vendor/stockfish/stockfish-19-lite-single.wasm
```

### Consulta dos dados

1. O nick é validado.
2. O perfil público e a lista de arquivos mensais são consultados.
3. Os arquivos mensais são consultados em ordem decrescente e sem requisições paralelas.
4. O sistema mantém apenas jogos com PGN e regras `chess`, ordena os registros pela data de término e seleciona até 100.
5. As partidas são analisadas uma a uma. Resultados concluídos são gravados incrementalmente no IndexedDB.

O endpoint mensal da PubAPI pode retornar `accuracies.white` e `accuracies.black` quando essa informação foi calculada pelo Chess.com. O campo é opcional. Quando ausente, a interface exibe que a precisão oficial não foi disponibilizada; não há estimativa substituindo esse dado.

### Motor

O Stockfish 19.0.2 WASM lite single-threaded roda como um Web Worker local. O `src/engine-client.js` cria o worker diretamente a partir de `vendor/stockfish/stockfish-19-lite-single.js`, seguindo a forma de uso documentada pelo projeto oficial. O arquivo `stockfish-19-lite-single.wasm` correspondente fica na mesma pasta do JavaScript, conforme exigido pelo build do motor.

O projeto não importa o motor dentro de um worker intermediário e não usa `importScripts()` para carregar o executável do Stockfish. Essa mudança evita a camada de bootstrap que estava impedindo a resposta UCI em alguns navegadores.

Na primeira inicialização, `run-local.bat` (Windows) ou `run-local.sh` (macOS/Linux) baixa os dois arquivos oficiais da versão 19.0.2. O inicializador tenta UNPKG, jsDelivr e os assets da release do GitHub, valida os tamanhos publicados dos dois arquivos e a assinatura WASM e só então inicia o servidor. Depois disso, o motor é carregado da própria origem local e não precisa acessar essas CDNs durante a análise.

O sistema envia `uci`, aguarda `uciok`, configura o hash, envia `isready` e só considera o motor pronto depois de `readyok`. O tempo limite é de 60 segundos para cobrir a compilação inicial do WASM. A variante single-threaded não exige `SharedArrayBuffer` nem cabeçalhos de isolamento de origem cruzada. O nível de profundidade é configurável (10, 14 ou 18); o projeto começa com profundidade 14.

O motor lite usa uma rede neural menor do que a versão completa. O tamanho publicado da combinação JavaScript + WASM é de aproximadamente 1,7 MB. A variante single-threaded não utiliza múltiplos núcleos; `setoption name Threads` não aumentaria o paralelismo nesta configuração.

### Fórmula da precisão calculada

Para cada posição, o motor devolve uma avaliação UCI em centipawns ou mate. O valor é convertido para a perspectiva das brancas. Em seguida, para cada jogada:

- `antes` = avaliação da posição antes da jogada, convertida para a perspectiva do jogador que moveu;
- `depois` = avaliação da posição após a jogada, também convertida para a perspectiva do jogador que moveu;
- `perdaCp = max(0, antes - depois)`;
- `precisão = 100 × exp(-perdaCp / escala)`.

A escala padrão é 300 centipawns e pode ser ajustada para 250 ou 400. A média da partida é a média aritmética das precisões das jogadas do jogador pesquisado que receberam avaliação numérica. Dados ausentes não entram como zero. O valor fica sempre entre 0% e 100%.

Limitações da métrica:

- É um índice próprio de perda de avaliação, não a fórmula interna do Chess.com.
- Avaliações de motor variam com profundidade, versão, hardware e rede neural.
- O tratamento de mate usa uma escala auxiliar de 10.000 centipawns-equivalentes, limitada para evitar valores fora da faixa da fórmula. Isso é uma aproximação para permitir comparação numérica, não uma avaliação material literal.
- A busca em profundidade fixa não garante que a melhor jogada encontrada seja matematicamente perfeita.

### Classificação própria das jogadas

Os limites são configuráveis no código (`src/accuracy.js`):

| Perda estimada | Categoria |
|---:|---|
| até 10 cp | Melhor jogada |
| até 25 cp | Excelente |
| até 60 cp | Boa |
| até 100 cp | Imprecisão |
| até 200 cp | Erro |
| acima de 200 cp | Erro grave |

Esses rótulos são categorias do ChessLytics, não rótulos oficiais do Chess.com.

## Utilização

1. Digite o nick público do Chess.com.
2. Aguarde a importação dos meses mais recentes.
3. O painel aparece enquanto o motor analisa a fila.
4. Selecione uma partida para percorrer o tabuleiro e os movimentos.
5. Use `Reanalisar` após alterar profundidade ou escala para recalcular aquela partida.
6. Abra o histórico para consultar análises já salvas neste navegador.

É possível cancelar a importação ou a análise. Cada partida só é marcada como analisada depois que todas as suas posições foram processadas. A aplicação grava checkpoints parciais a cada cinco jogadas e ao cancelar uma busca em andamento. Na próxima consulta do mesmo nick, ela pode retomar uma partida interrompida desde que a profundidade e a escala sejam as mesmas. Partidas concluídas permanecem no IndexedDB.

## Armazenamento e privacidade

Os resultados de análise, PGNs associados, checkpoints parciais e histórico são gravados apenas no IndexedDB do navegador. O projeto não envia análises a um servidor próprio. Use `Apagar dados locais` nas configurações para limpar o banco local. Limpar dados do site no navegador também remove esse cache.

Os PGNs e metadados são recebidos da API pública do Chess.com. O projeto não acessa partidas privadas, não solicita credenciais e não faz scraping de páginas do site.

## Limitações conhecidas

- O projeto analisa partidas padrão (`rules: chess`) com PGN disponível. Variantes como Chess960 são ignoradas.
- A PubAPI atualiza seus arquivos em intervalos próprios; partidas recém-terminadas podem não aparecer imediatamente.
- Os dados públicos e a disponibilidade da API dependem do Chess.com. O serviço pode retornar erros ou HTTP 429.
- A API não oferece garantia de precisão oficial para todas as partidas.
- A análise de 100 partidas em profundidade 14 pode consumir bastante CPU, memória e tempo. O motor é single-threaded nesta configuração; baixar a profundidade reduz o custo.
- O motor lite é menor e mais fraco que a versão Stockfish completa.
- Os comentários explicativos são regras determinísticas baseadas nas perdas calculadas, não texto de uma IA generativa.
- O diagnóstico usa critérios simples e documentados no código: início até os primeiros 20 plies, posição desfavorável abaixo de -1,00 na perspectiva de quem moveu e final com até oito peças que não sejam reis. As conclusões só aparecem com amostra mínima quando aplicável.
- A versão estática depende de acesso à PubAPI e a CDNs. Se CORS for bloqueado pelo ambiente, será necessário configurar um backend/proxy próprio.


### Quando o motor não carrega

1. Feche a aba do ChessLytics e execute novamente `run-local.bat`.
2. Confira se estes dois arquivos existem dentro da pasta `vendor/stockfish`:
   - `stockfish-19-lite-single.js` (aproximadamente 28 KB)
   - `stockfish-19-lite-single.wasm` (aproximadamente 1,85 MB)
3. Se algum arquivo estiver ausente, o inicializador tentará baixá-lo novamente de três fontes. Leia a mensagem do PowerShell para identificar qual fonte foi bloqueada.
4. Acesse pelo endereço `http://127.0.0.1:8000`, não abra o HTML com `file://`.
5. Se os dois arquivos estiverem presentes e ainda houver falha, abra o console do navegador (F12) e verifique erros de Web Worker ou WebAssembly. O painel de erro agora indica se o worker local não foi carregado ou se o protocolo UCI não respondeu.

O motor não é marcado como pronto apenas porque o arquivo JavaScript carregou. A aplicação exige as respostas `uciok` e `readyok` do protocolo UCI.

## Comentários do treinador

A revisão individual agora apresenta comentários automáticos baseados em dados concretos do Stockfish: perda estimada de avaliação, lance principal, variante principal (PV) convertida para notação algébrica e categoria da jogada. O painel diferencia os lances do jogador consultado e os lances do adversário, além de criar um resumo da partida com os lances de melhor precisão e o lance que mais merece revisão.

Esses comentários não são gerados por um modelo de linguagem. Eles usam regras transparentes e dados do motor. Quando a avaliação não sustenta um motivo tático específico, a interface informa essa limitação em vez de inventar uma explicação. A variante principal é uma continuação sugerida pelo motor, não a única sequência legal possível. Análises antigas continuam no cache sem serem refeitas em lote; para uma partida antiga que ainda não guardou a variante, use “Gerar linha do treinador” na revisão dessa partida. Isso atualiza somente a partida selecionada.

## Identidade visual 1.1.0

A interface foi atualizada com paleta roxa escura, detalhes lavanda, tipografia Inter e Space Grotesk, fontes maiores, maior contraste, cartões de revisão e melhor adaptação para telas menores. A fonte web é carregada do Google Fonts; sem conexão, o site usa fontes do sistema como alternativa.

## Dependências e versões

- `chess.js` 1.4.0 — regras, validação, interpretação PGN e tabuleiro, carregado via jsDelivr.
- `stockfish.js` / Stockfish 19.0.2 — engine WASM lite single-threaded, baixado localmente pelo script de instalação a partir da release oficial.
- HTML5, CSS3 e JavaScript ES Modules, sem framework de interface.

Licenças: chess.js é MIT. Stockfish.js/Stockfish é GPL-3.0. Consulte os projetos originais antes de redistribuir versões modificadas do motor.

## Testes

Execute:

```bash
npm test
```

A suíte automatizada inclui testes para criação direta do Web Worker local, recepção de `uciok` e `readyok`, mensagens UCI agrupadas, timeout, captura da variante principal (PV), comentários do treinador, resumos de partida, conversão de avaliações e resposta de análise simulada.

Os testes automatizados cobrem conversão de avaliações UCI, perda de avaliação, limites de classificação, importação e ordenação das 100 partidas mais recentes e o fluxo de comunicação do worker. Eles não substituem uma validação manual com o binário WASM real no navegador.

## Referências técnicas

- PubAPI Chess.com: https://support.chess.com/en/articles/9650547-what-is-the-pubapi-and-how-do-i-use-it
- Stockfish.js: https://github.com/nmrugg/stockfish.js
- chess.js: https://www.npmjs.com/package/chess.js
