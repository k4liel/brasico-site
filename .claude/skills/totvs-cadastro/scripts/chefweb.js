// Chef Web (TOTVS): ler e gravar produtos pela própria tela, no navegador do app.
//
// COMO USAR
// 1. A pessoa entra no Chef Web e escolhe a loja. Confira o nome da loja no topo.
// 2. Clique em a[href="/Cadastros/ProdutoServico"] e espere a lista carregar.
// 3. Cole este arquivo inteiro na ferramenta de JavaScript do navegador. Ele só define funções: não grava nada.
// 4. Leitura (livre):  await cw.lista()  ·  await cw.ficha(28)
// 5. Gravação (só o que o dono aprovou, um item de teste primeiro):
//      await cw.novo({...})                         cadastra (não mexe em código que já existe)
//      await cw.mudar(28, {PrecoVenda: '45,00'})    muda só esses campos
//      await cw.inativar(173)                       inativa (não reativa)
// 6. Em lote, rode em segundo plano e consulte o andamento: a ferramenta corta chamadas longas.
//      cw.lote([173, 174], cw.inativar); depois: cw.andamento
//    O lote para na primeira falha.
//
// Origem: scripts usados na loja 50 em 04, 05 e 16/12/2026, reunidos num arquivo só.
// Se a TOTVS mudar a tela, confira os nomes dos campos antes de gravar.

(() => {
  const FICHA = '/Cadastros/ProdutoServico/Edit?id=';

  // Em aba escondida o navegador segura o setTimeout; o Worker não sofre com isso.
  const relogio = new Worker(URL.createObjectURL(new Blob(
    ['onmessage=e=>setTimeout(()=>postMessage(e.data.id),e.data.ms)'], { type: 'text/javascript' })));
  const fila = {};
  let seq = 0;
  relogio.onmessage = (e) => { const f = fila[e.data]; delete fila[e.data]; if (f) f(); };
  const dormir = (ms) => new Promise((r) => { const id = ++seq; fila[id] = r; relogio.postMessage({ id, ms }); });
  const esperar = async (fn, ms = 15000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      try { const v = fn(); if (v) return v; } catch (e) { /* a tela ainda está carregando */ }
      await dormir(200);
    }
    return null;
  };

  const visivel = (sel, texto) => [...document.querySelectorAll(sel)]
    .find((x) => x.offsetParent && (!texto || x.innerText.trim() === texto));
  const por = (id, v) => dijit.byId(id).set('value', v);
  const ler = (id) => dijit.byId(id)?.get('value');
  const numero = (v) => parseFloat(String(v ?? '').replace(',', '.')) || 0;
  const reais = (n) => Number(n).toFixed(2).replace('.', ',');
  const escolher = (combo, texto) => {
    for (let i = 0; i < combo.GetItemCount(); i++) {
      if (combo.GetItem(i).text.trim().toUpperCase() === texto.toUpperCase()) { combo.SetSelectedIndex(i); return true; }
    }
    return false;
  };
  const gradeParada = () => esperar(() => !dataGrid.InCallback(), 20000);
  const invalidos = () => dijit.registry.toArray()
    .filter((w) => w.isValid && w.domNode && w.domNode.offsetParent && !w.isValid()).map((w) => w.id);

  // ---------- Leitura ----------

  // A ficha gravada no servidor (não o que está na tela).
  async function ficha(codigo) {
    const r = await fetch(FICHA + codigo, { headers: { 'X-Requested-With': 'XMLHttpRequest' } });
    const html = await r.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const v = (id) => doc.getElementById(id)?.getAttribute('value');
    const i = html.indexOf('function preencheCombos');
    const combos = i < 0 ? '' : html.slice(i, i + 6000);
    const combo = (k) => {
      const m = combos.match(new RegExp('#' + k + "'\\)\\.val\\(\"([^\"]*)\"\\)"))
        || combos.match(new RegExp("byId\\(['\"]" + k + "['\"]\\)\\.set\\(['\"]value['\"], ?\"([^\"]*)\""));
      return m ? m[1] : null;
    };
    let local = null;
    const j = html.indexOf("itemsValue=['NENHUM'");
    if (j > 0) {
      const m = html.slice(Math.max(0, j - 200), j).match(/savedSelectedIndex = (-?\d+)/);
      const itens = html.slice(j, j + 200).match(/\[([^\]]*)\]/)[1].split(',').map((x) => x.replace(/'/g, ''));
      local = m ? itens[+m[1]] : null;
    }
    return {
      codigo: v('CodigoProduto'), nome: v('NomeProduto'), preco: v('PrecoVenda'), local,
      ncm: v('CodNCM'), cest: v('CodCEST'), tributo: combo('Tributo'),
      cst: (html.match(/var valor = "(\d*)"/) || [])[1], cfop: v('CFOPVendaID'),
      icms: v('Imposto'), reducao: v('PerReducaoBCICMS'),
      cstPis: combo('CSTPIS'), pis: v('PIS'), cstCofins: combo('CSTCOFINS'), cofins: v('COFINS'),
      cstIbsCbs: v('Produto_CST_IBS_CBS_VI'), cClassTrib: v('Produto_ClassTribIBSCBS_VI'),
      reducaoCbs: v('ReducaoCBS'), tipoItem: combo('TipoItem'),
    };
  }

  // Todos os produtos da lista: código → nome, preço, subgrupo e se está inativo.
  async function lista() {
    if (dataGrid.Refresh) dataGrid.Refresh();
    await gradeParada();
    const out = {};
    for (let p = 0; p < dataGrid.GetPageCount(); p++) {
      dataGrid.GotoPage(p);
      await dormir(250);
      await esperar(() => !dataGrid.InCallback() && dataGrid.GetPageIndex() === p, 20000);
      await dormir(200);
      const linhas = await new Promise((r) => dataGrid.GetPageRowValues('CodigoProduto;NomeProduto;PrecoVenda;Subgrupo;Desativado', r));
      for (const l of linhas) out[l[0]] = { nome: l[1], preco: l[2], subgrupo: l[3], inativo: l[4] };
    }
    return out;
  }

  // ---------- Gravação ----------

  // Campos do formulário aberto, para saber exatamente o que mudou.
  function foto() {
    const o = {};
    document.querySelectorAll('input[id],select[id],textarea[id]').forEach((e) => {
      if (/dataGrid|DXFR|^ml-|CampoPesquisa|BuscaPesquisa|ClearSession|^DX|_DDD_|_KBS/.test(e.id)) return;
      const w = dijit.byId(e.id);
      o[e.id] = e.type === 'checkbox' ? e.checked : (w && w.get ? String(w.get('value')) : e.value);
    });
    return o;
  }
  const igual = (a, b) => {
    const z = (v) => (/^(undefined|0([.,]0+)?|)$/.test(String(v)) ? '0' : String(v));
    return z(a) === z(b);
  };
  async function fotoEstavel() {
    let a = foto();
    for (let i = 0; i < 12; i++) {
      await dormir(800);
      const b = foto();
      if (Object.keys(b).every((k) => a[k] === b[k])) return b;
      a = b;
    }
    return a;
  }
  async function fecharAviso() {
    const ok = visivel('button', 'OK');
    if (ok) { ok.click(); await dormir(1200); }
  }

  // Muda só os campos pedidos de um produto que já existe. Recusa salvar se outro campo mudou junto.
  // Ex.: cw.mudar(28, {PrecoVenda: '45,00', PerReducaoBCICMS: '88,00'})
  async function mudar(codigo, campos) {
    await fecharAviso();
    const cancelar = visivel('#toolBarCancelItem');
    if (cancelar) {
      cancelar.click(); await dormir(1500);
      const sim = visivel('button', 'Sim');
      if (sim) { sim.click(); await dormir(1500); }
    }
    if (dijit.byId('CodigoProduto')) por('CodigoProduto', '-1');
    editSelectedFieldValueCallback(codigo);
    const abriu = await esperar(() => String(ler('CodigoProduto')) === String(codigo) && ler('NomeProduto')
      && dijit.byId('CSTVenda') && document.getElementById('CodigoProduto').offsetParent, 35000);
    if (!abriu) return 'nao abriu';
    await dormir(2200);
    const antes = await fotoEstavel();
    for (const [k, v] of Object.entries(campos)) {
      if (!dijit.byId(k)) return 'campo nao existe: ' + k;
      por(k, v);
    }
    await dormir(2500);
    const depois = foto();
    const amais = Object.keys(depois).filter((k) => !igual(antes[k], depois[k]) && !(k in campos));
    if (amais.length) return 'nao salvei, mudou campo a mais: ' + amais.join(',');
    const ruins = invalidos();
    if (ruins.length) return 'campo invalido: ' + ruins.join(',');
    visivel('#toolBarSaveItem').click();
    const msg = await esperar(() => (document.body.innerText
      .match(/[^\n]*(salvos com sucesso|erro|inválid|obrigat|não é permitid)[^\n]*/i) || [])[0], 24000);
    await fecharAviso();
    return /sucesso/i.test(msg || '') ? 'ok' : (msg || 'sem resposta').trim();
  }

  // Preenche o formulário de produto novo.
  async function preencher(p) {
    const erros = [];
    por('CodigoProduto', String(p.codigo));
    por('Descricao', p.nome); por('NomeProduto', p.nome); por('TextoFiscal', p.nome);
    por('PrecoVenda', p.preco);
    if (!escolher(grupoComponent, p.grupo)) erros.push('grupo');
    await dormir(400);
    if (!escolher(subgrupoComponent, p.subgrupo)) erros.push('subgrupo');

    const l = listComboLocaisImpressao;
    comboLocaisImpressao.ShowDropDown(); await dormir(400);
    if (l.GetSelectedValues().join() !== p.local) {
      let li = -1;
      for (let i = 0; i < l.GetItemCount(); i++) if (l.GetItem(i).text === p.local) li = i;
      if (li < 0) erros.push('local'); else l.GetItemRow(li).click();
    }
    await dormir(400); comboLocaisImpressao.HideDropDown();

    // O Chef Web troca o NCM pelo CEST e vice-versa: preenche, espera e confere.
    const parNcm = () => { window.codigoNCM = p.ncm; window.codigoCEST = p.cest; };
    parNcm(); por('CodNCM', p.ncm); por('CodCEST', p.cest); parNcm(); await dormir(2500);
    if (document.getElementById('CodCEST').value !== p.cest || document.getElementById('CodNCM').value !== p.ncm) {
      por('CodNCM', p.ncm); await dormir(1500); por('CodCEST', p.cest); parNcm(); await dormir(2500);
    }

    por('TipoItem', '00');
    por('Tributo', p.tributo); await dormir(600); // T = tributado, F = substituição
    por('Imposto', reais(p.icms)); por('PerReducaoBCICMS', reais(p.reducao));
    por('CFOPVenda', p.cfop); document.getElementById('CFOPVendaID').value = p.cfop;
    por('CSTVenda', p.cst);
    por('CSTPIS', p.cstPis); await dormir(600);
    if (p.cstPis === '01') {
      por('PISTipoCalculo', 'PERCENTUAL'); await dormir(300); por('PIS', '0,65');
      por('CSTCOFINS', '01'); await dormir(600);
      por('COFINSTipoCalculo', 'PERCENTUAL'); await dormir(300); por('COFINS', '3,00');
    } else { por('CSTCOFINS', p.cstPis); await dormir(300); } // 04 = monofásico, sem alíquota

    Produto_CST_IBS_CBS.SetValue(p.cstIbsCbs);
    const ct = Produto_ClassTribIBSCBS;
    ct.GetInputElement().value = p.cClassTrib;
    try { ct.filterStrategy.Filtering(); } catch (e) { /* a lista já está aberta */ }
    const achou = await esperar(() => {
      for (let i = 0; i < ct.GetItemCount(); i++) {
        if (ct.GetItem(i).text.startsWith(p.cClassTrib)) { ct.SetSelectedIndex(i); return true; }
      }
      return false;
    }, 10000);
    if (!achou) erros.push('cClassTrib');
    try { PreencheReducaoCbsIbsProduto(''); } catch (e) { erros.push('reducao IBS/CBS'); }
    // Alíquotas de teste de 2026. Em 2027 mudam (LC 214/2025, arts. 344 e 347): confirme antes de usar.
    por('PercentualCBS', p.cbs || '0,90'); por('PercentualIBSUF', p.ibsUf || '0,10'); por('PercentualIBSMun', p.ibsMun || '0,00');
    await dormir(2500);
    return erros;
  }

  const CAMPOS = ['codigo', 'nome', 'local', 'ncm', 'cest', 'tributo', 'cst', 'cfop', 'cstPis', 'cstIbsCbs', 'cClassTrib'];
  const diferencas = (p, g) => [
    ...CAMPOS.filter((k) => String(p[k] ?? '') !== String(g[k] ?? '')),
    ...['preco', 'icms', 'reducao'].filter((k) => numero(p[k]) !== numero(g[k])),
    ...(g.cstCofins === g.cstPis ? [] : ['cstCofins']),
    ...(numero(g.pis) === (p.cstPis === '01' ? 0.65 : 0) ? [] : ['pis']),
    ...(numero(g.cofins) === (p.cstPis === '01' ? 3 : 0) ? [] : ['cofins']),
  ].map((k) => `${k}: pedido ${p[k]}, gravado ${g[k]}`);

  // Cadastra um produto novo, salva e relê a ficha gravada. Exemplo (perfil A, comida):
  // cw.novo({codigo: 0, nome: 'NOME DO PRATO', preco: '0,00', grupo: '...', subgrupo: 'PASTA', local: 'COZINHA',
  //   ncm: '21069090', cest: '', tributo: 'T', cst: '000', cfop: '5102', icms: 20, reducao: 88,
  //   cstPis: '01', cstIbsCbs: '200', cClassTrib: '200047'})
  async function novo(p) {
    const ja = await ficha(p.codigo).catch(() => ({}));
    if (String(ja.codigo) === String(p.codigo) && ja.nome) return 'codigo ja existe: ' + ja.nome;
    let pronto = null;
    for (let k = 0; k < 2 && !pronto; k++) {
      visivel('#toolBarNewItem').click();
      pronto = await esperar(() => document.getElementById('CodigoProduto')?.offsetParent
        && ler('CodigoProduto') === '0' && ler('NomeProduto') === '' && dijit.byId('dataGridEstoqueFornecedor'), 40000);
    }
    if (!pronto) return 'formulario nao abriu';
    await dormir(2500);
    const erros = [...await preencher(p), ...invalidos()];
    if (document.getElementById('CodNCM').value !== p.ncm) erros.push('NCM trocado pela tela');
    if (document.getElementById('CodCEST').value !== p.cest) erros.push('CEST trocado pela tela');
    if (erros.length) return 'nao salvei: ' + erros.join(', ');

    visivel('#toolBarSaveItem').click();
    const t0 = Date.now();
    const r = await esperar(() => {
      const nao = visivel('button.btn-danger', 'Não'); // "deseja cadastrar outro?"
      if (nao) return { nao };
      if (Date.now() - t0 < 12000) return null;
      const erro = [...document.querySelectorAll('.toast-message,.alert-danger,.noty_text,.jconfirm-content,.modal-body')]
        .filter((x) => x.offsetParent && x.innerText.trim()).map((x) => x.innerText.trim()).join(' / ');
      return erro ? { erro } : null;
    }, 35000);
    if (!r) return 'sem resposta ao salvar: confira a ficha antes de tentar de novo';
    if (r.erro) return 'erro: ' + r.erro.slice(0, 200);
    r.nao.click();
    await esperar(() => !document.getElementById('CodigoProduto')?.offsetParent, 30000);
    await dormir(1500);
    const dif = diferencas(p, await ficha(p.codigo));
    return dif.length ? 'salvou, mas ficou diferente: ' + dif.join('; ') : 'ok';
  }

  async function acharLinha(codigo) {
    for (let p = 0; p < dataGrid.GetPageCount(); p++) {
      dataGrid.GotoPage(p);
      await dormir(250);
      await esperar(() => !dataGrid.InCallback() && dataGrid.GetPageIndex() === p, 20000);
      await dormir(250);
      const linhas = await new Promise((r) => dataGrid.GetPageRowValues('CodigoProduto;Desativado', r));
      const i = linhas.findIndex((l) => Number(l[0]) === Number(codigo));
      if (i >= 0) return { indice: dataGrid.GetTopVisibleIndex() + i, inativo: linhas[i][1] };
    }
    return null;
  }

  // Inativa pelo botão da tela. Use uma aba só. O botão é liga/desliga: quem já está inativo é pulado.
  async function inativar(codigo) {
    const a = await acharLinha(codigo);
    if (!a) return 'nao achei';
    if (a.inativo) return 'ja inativo';
    dataGrid.SetFocusedRowIndex(a.indice);
    await dormir(700); await gradeParada();
    const foco = await new Promise((r) => dataGrid.GetRowValues(dataGrid.GetFocusedRowIndex(), 'CodigoProduto;Desativado', r));
    if (Number(foco[0]) !== Number(codigo) || foco[1]) return 'linha errada em foco: ' + foco;
    ativarInativarProduto();
    const sim = await esperar(() => /Deseja Inativar o produto/.test(document.body.innerText) && visivel('button', 'Sim'), 8000);
    if (!sim) return 'a pergunta nao apareceu';
    sim.click();
    await dormir(1500); await gradeParada(); await fecharAviso();
    for (let k = 0; k < 3; k++) {
      const d = await acharLinha(codigo);
      if (d && d.inativo) return 'ok';
      await dormir(3000);
    }
    return 'nao inativou';
  }

  // Roda em segundo plano, um de cada vez, e para na primeira falha.
  function lote(itens, acao) {
    const a = { total: itens.length, resultado: [], fim: false };
    cw.andamento = a;
    (async () => {
      for (const item of itens) {
        let r;
        try { r = await acao(item); } catch (e) { r = 'erro: ' + e.message; }
        a.resultado.push([item.codigo ?? item, r]);
        if (r !== 'ok' && r !== 'ja inativo') break;
      }
      a.fim = true;
    })();
    return 'rodando ' + itens.length + ' itens; consulte cw.andamento';
  }

  window.cw = { ficha, lista, novo, mudar, inativar, lote, dormir, andamento: null };
})();
'cw pronto: ' + Object.keys(window.cw).join(', ');
