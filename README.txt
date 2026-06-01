CONTROLE FINANCEIRO PESSOAL - VERSÃO PRONTA COM APPS SCRIPT AUTOMÁTICO
GitHub Pages + PWA + Google Sheets / Apps Script

BACKEND JÁ CONFIGURADO

Esta versão já vem com a URL do Apps Script configurada no script.js:
https://script.google.com/macros/s/AKfycbzb1XlFawL49EtVr0tUVzp2LFmUWAb9kzCcycNHs2ZdPLcEwHjH1GUmnVkQcmypZ40VkQ/exec

Você NÃO precisa colar URL dentro do site.
Você NÃO precisa configurar Apps Script novamente, desde que essa implantação já esteja publicada como Web App e com acesso permitido.

ARQUIVOS INCLUÍDOS

1. index.html
2. style.css
3. script.js
4. Code.gs
5. manifest.json
6. service-worker.js
7. offline.html
8. .nojekyll
9. icons/icon-192.png
10. icons/icon-512.png

COMO TESTAR NO COMPUTADOR

1. Extraia o ZIP.
2. Abra o arquivo index.html no navegador.
3. O app já tentará carregar os dados do Google Sheets usando a URL fixa.
4. Se estiver sem internet ou se a implantação do Apps Script não estiver autorizada/publicada, ele mantém os dados localmente no navegador.

COMO SUBIR NO GITHUB PAGES

1. Crie um repositório no GitHub.
2. Envie todos os arquivos e pastas exatamente como estão no ZIP.
3. No GitHub, vá em Settings > Pages.
4. Source: Deploy from a branch.
5. Branch: main.
6. Folder: /root.
7. Salve e aguarde o link ser gerado.

COMO INSTALAR NO CELULAR

Android / Chrome:
1. Abra o link do GitHub Pages.
2. Toque nos três pontos.
3. Toque em Instalar app ou Adicionar à tela inicial.

IPhone / Safari:
1. Abra o link do GitHub Pages no Safari.
2. Toque em Compartilhar.
3. Toque em Adicionar à Tela de Início.

FUNCIONALIDADES

- Dashboard financeiro.
- Cartões.
- Faturas mensais por cartão, sem lançar compra por compra.
- Contas básicas.
- Gastos avulsos.
- Receitas/entradas.
- Dívidas.
- Projeção dos próximos 12 meses.
- Visualização mensal.
- Comprovantes com upload de imagem/PDF.
- Captura de foto pelo navegador quando permitido.
- OCR com Tesseract.js e PDF.js.
- Revisão manual antes de lançar como Custo/Gasto ou Lucro/Entrada.
- Autosync com Google Sheets via Apps Script.
- Instalação como app no celular via PWA.

BOTÕES IMPORTANTES

- Atualizar: carrega dados do Google Sheets.
- Sincronizar agora: envia os dados atuais do navegador para o Google Sheets.
- Testar conexão: verifica se o Web App está respondendo.

OBSERVAÇÕES IMPORTANTES

1. A câmera funciona melhor em HTTPS, por isso recomenda-se usar GitHub Pages no celular.
2. O OCR precisa de internet, pois usa Tesseract.js e PDF.js por CDN.
3. O arquivo Code.gs foi mantido no ZIP apenas como backup/documentação do backend. Se sua implantação atual já estiver correta, não precisa mexer nele.
4. Se o app mostrar falha de sincronização, verifique se o Apps Script foi publicado como Web App com acesso para qualquer pessoa.
