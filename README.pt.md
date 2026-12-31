# pt-business-tools

Pequenos programas em JavaScript, testados, para verificações do dia a dia das empresas em Portugal. Sem dependências, sem compilação e sem enviar nada para lado nenhum: cada ficheiro corre como um `<script>` simples no navegador ou com `require` no Node 18 ou mais recente.

[Read in English](README.md)

## O que tem

- **`src/nif-iban.js`** verifica um NIF ou NIPC (dígito de controlo com pesos 9 a 2, módulo 11; tipo pelos primeiros algarismos, Decreto-Lei 14/2013, art. 4.º e 6.º), qualquer IBAN (ISO 13616, MOD 97-10, comprimento de 102 países) e um NIB, e diz o banco.
- **`src/late-interest.js`** calcula os juros de mora semestre a semestre, com a taxa oficial de cada semestre desde 2020 tal como a dá o aviso no Diário da República (Portaria 277/2013, DL 62/2013; civil 4 %, Portaria 291/2003).
- **`src/wifi-card.js`** transforma o nome da rede e a palavra-passe no texto `WIFI:` que as câmaras dos telemóveis leem, e desenha ele próprio o código QR (ISO/IEC 18004, nível M) em SVG, PNG ou canvas.

## Como usar

Copie para o seu projeto o ficheiro de `src/` e os dados de `data/`:

```html
<script src="nif-iban.js"></script>
<script>W2Check.describe(W2Check.check('123456789'), 'pt').verdict;   // "Bem escrito"</script>
```

No Node: `require('./nif-iban.js')`. Em `examples/` há um pequeno script para Node e uma página HTML simples para cada programa (sirva a pasta, por exemplo com `python3 -m http.server`).

## Limites

- Um dígito de controlo certo não prova que o NIF ou o IBAN exista, nem de quem é. Para números de IVA da UE, use o VIES.
- Os juros são um cálculo, não aconselhamento jurídico. Datas depois do último semestre de `data/rates.json` são recusadas, não adivinhadas.

## Dados e atualização

- **`data/banks.json`:** "Lista IBAN" do Banco de Portugal, lista de 4 de dezembro de 2026 (lida a 23 de dezembro de 2026), 170 instituições com 103 códigos de banco.
- **`data/rates.json`:** 14 semestres, de 2020 ao fim de 2026, cada um com o aviso e a ligação. **Em janeiro e em julho** sai o aviso novo (até 15 de janeiro / 15 de julho); junte a linha com `scripts/rates.py` e corra `scripts/oracle.py` e `node --test`. O 1.º semestre de 2027 ainda não saiu: datas a partir de 1 de janeiro de 2027 recebem "ainda não foi publicada".
- **`data/iban-countries.json`:** o registo IBAN da SWIFT, 102 países.

## Testes

`node --test`: 69 testes, sem descarregar nada, incluindo 1 000 NIF aleatórios e 60 casos de juros comparados com um oráculo independente em Python. Os números dos testes são exemplos oficiais ou gerados.

## API

A referência completa, com todos os campos, está no [README em inglês](README.md#api). Em resumo:

- `W2Check.check(valor, {banks, countries})`, `checkList(texto, dados)` (até 2 000 linhas), `describe(resultado, 'pt')` e `toCSV(lista, 'pt')` (separador `;`). O veredicto diz "Bem escrito" ou "Com erro", nunca "válido".
- `W2Juros.calc({cents, kind, due | received, paid, contractRate?, compensation?}, rates)` e `describe(resultado, 'pt')`.
  - `kind`: `'dl62'` (entre empresas, ou entre uma empresa e uma entidade pública), `'s3'` (outro crédito de uma empresa comercial) ou `'civil'`.
  - Os juros contam a partir do dia seguinte ao vencimento. Sem data acordada, o vencimento é 30 dias depois de receber a fatura.
  - Os 40 EUR (DL 62/2013, art. 7.º) entram por omissão em `dl62` e nunca numa dívida civil.
- `W2Wifi.wifi({ssid, password, security, hidden})`, `encode(texto)`, `toSVG(qr)`, `toPNG(qr, {scale, dpi})`, `parseWifi(texto)` e `card(campos, {langs: ['pt', 'en']})`.

## Licença

MIT. Correções são bem-vindas como issues, sobretudo a taxa de um semestre novo ou uma mudança na lista de bancos.

Feito pela [The W2 Collective](https://thew2collective.com/), uma empresa de software no Funchal, na Madeira. O mesmo tipo de código corre na nossa [calculadora de IVA](https://thew2collective.com/calculadora-iva/) e na [contagem de dias úteis](https://thew2collective.com/dias-uteis/), grátis.

<!-- A juntar quando estiverem no ar (confirmar cada uma com curl -4, resposta 200; nunca ligar antes):
- Verificador de NIF e IBAN: https://thew2collective.com/validar-nif-e-iban/
- Calculadora de juros de mora: https://thew2collective.com/calcular-juros-de-mora/
- Cartão do Wi-Fi para alojamento local: https://thew2collective.com/livro-de-informacoes-alojamento-local/#wifi
-->
