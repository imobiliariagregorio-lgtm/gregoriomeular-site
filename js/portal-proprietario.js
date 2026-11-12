
const $ = (sel) => document.querySelector(sel);
const fmtMoney = (v) => (v === null || v === undefined) ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtMonth = (d) => d ? new Date(d + 'T00:00:00').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }) : '—';

const STATUS_LABEL = { pago: 'Pago', pendente: 'Pendente', atrasado: 'Atrasado', cancelado: 'Cancelado' };

document.getElementById('year') && (document.getElementById('year').textContent = new Date().getFullYear());

async function init() {
  const { data: { session } } = await supabase.auth.getSession();
  if (session) {
    await carregarPessoaEDashboard(session);
  }
}

async function carregarPessoaEDashboard(session) {
  const { data: pessoas, error } = await supabase
    .from('pessoas')
    .select('*')
    .eq('auth_user_id', session.user.id);

  const proprietarios = (pessoas || []).filter((p) => (p.papeis || []).includes('proprietario'));

  if (error || !proprietarios.length) {
    mostrarErroLogin('Este login não está liberado para o Portal do Proprietário. Fale com seu corretor.');
    await supabase.auth.signOut();
    return;
  }

  $('#loginWrap').hidden = true;
  $('#dashboard').hidden = false;
  // Um mesmo login pode reunir mais de uma pessoa (ex: mãe e filha donas de imóveis em conjunto) —
  // mostra os dois nomes quando for o caso.
  $('#ownerName').textContent = proprietarios.map((p) => p.nome).join(' & ');

  const pessoaIds = proprietarios.map((p) => p.id);
  await Promise.all([carregarImoveis(proprietarios), carregarRepasses(proprietarios), montarSecaoIR(proprietarios)]);
}

// ==== Relatório de Imposto de Renda — só liberado dentro do prazo configurado pelo Gregório ====
async function montarSecaoIR(proprietarios) {
  const wrap = $('#irStatusWrap');
  const pessoaIds = proprietarios.map((p) => p.id);
  const anoAnterior = new Date().getFullYear() - 1;

  let config;
  try {
    const resp = await supabase.from('config_site').select('ir_declaracao_inicio, ir_declaracao_fim, razao_social, cnpj').eq('id', 1).maybeSingle();
    if (resp.error) throw resp.error;
    config = resp.data;
  } catch (err) {
    console.error('Erro ao carregar prazo do relatório de IR:', err);
    mostrarErroRelatorioIR();
    return;
  }

  const hoje = new Date().toISOString().slice(0, 10);
  const dentroDoPrazo = config?.ir_declaracao_inicio && config?.ir_declaracao_fim && hoje >= config.ir_declaracao_inicio && hoje <= config.ir_declaracao_fim;

  if (!dentroDoPrazo) {
    const fmtData = (d) => d ? new Date(d + 'T00:00:00').toLocaleDateString('pt-BR') : '—';
    wrap.innerHTML = `<div><strong>Ainda não disponível.</strong><span class="portal-item-sub">O relatório do ano de ${anoAnterior} fica disponível para download de ${fmtData(config?.ir_declaracao_inicio)} a ${fmtData(config?.ir_declaracao_fim)} — o período em que a Receita Federal recebe a declaração do Imposto de Renda.</span></div>`;
    return;
  }

  wrap.innerHTML = `<div><strong>Relatório do ano de ${anoAnterior} disponível.</strong><span class="portal-item-sub">Traz o total repassado a você em todos os 12 meses de ${anoAnterior}, para declarar no Imposto de Renda.</span></div><button class="btn btn-primary btn-sm" id="irGerarProprioBtn">Gerar relatório de ${anoAnterior}</button>`;

  $('#irGerarProprioBtn').addEventListener('click', async () => {
    const btn = $('#irGerarProprioBtn');
    btn.disabled = true;
    btn.textContent = 'Gerando...';

    try {
      const dataInicio = `${anoAnterior}-01-01`;
      const dataFim = `${anoAnterior}-12-31`;

      const { data: contratos, error: erroContratos } = await supabase
        .from('contratos')
        .select('id, vendedor_locador_id, imoveis(titulo, endereco)')
        .in('vendedor_locador_id', pessoaIds)
        .eq('tipo', 'locacao');

      if (erroContratos) throw erroContratos;

      const nomeporId = Object.fromEntries(proprietarios.map((p) => [p.id, p.nome]));
      let totalGeral = 0;
      const blocos = [];

      for (const contrato of (contratos || [])) {
        const { data: cobrancas, error: erroCobrancas } = await supabase
          .from('cobrancas')
          .select('referencia, valor_base, cobranca_ajustes(*)')
          .eq('contrato_id', contrato.id)
          .gte('referencia', dataInicio)
          .lte('referencia', dataFim)
          .order('referencia');

        if (erroCobrancas) throw erroCobrancas;
        if (!cobrancas || !cobrancas.length) continue;

        const { data: contratoCompleto, error: erroContrato } = await supabase.from('contratos').select('taxa_administracao_percentual').eq('id', contrato.id).maybeSingle();
        if (erroContrato) throw erroContrato;
        const taxa = Number(contratoCompleto?.taxa_administracao_percentual || 0);

        let totalImovel = 0;
        const nomesMesesAbrev = ['', 'Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
        const linhas = cobrancas.map((cb) => {
          const bruto = Number(cb.valor_base || 0);
          let ajusteProprietario = 0;
          (cb.cobranca_ajustes || []).forEach((a) => {
            const v = Number(a.valor) || 0;
            if (a.tipo === 'acrescimo' && a.destino === 'proprietario') ajusteProprietario += v;
            if (a.tipo === 'desconto' && a.destino === 'proprietario') ajusteProprietario += v;
            if (a.tipo === 'desconto' && a.origem === 'proprietario') ajusteProprietario -= v;
          });
          const liquido = bruto * (1 - taxa / 100) + ajusteProprietario;
          totalImovel += liquido;
          totalGeral += liquido;
          const [ay, am] = cb.referencia.split('-');
          return `<tr><td>${nomesMesesAbrev[Number(am)]}/${ay}</td><td>${fmtMoney(liquido)}</td></tr>`;
        }).join('');

        blocos.push(`
          <div style="margin-top:14px;">
            <p style="font-weight:700;margin:0 0 4px;">${nomeporId[contrato.vendedor_locador_id] ? nomeporId[contrato.vendedor_locador_id] + ' — ' : ''}${contrato.imoveis?.titulo || 'Imóvel'} ${contrato.imoveis?.endereco ? '(' + contrato.imoveis.endereco + ')' : ''}</p>
            <table class="portal-table"><thead><tr><th>Mês</th><th>Repassado</th></tr></thead><tbody>${linhas}</tbody></table>
            <p style="text-align:right;font-weight:700;">Subtotal: ${fmtMoney(totalImovel)}</p>
          </div>
        `);
      }

      if (!blocos.length) {
        // Nenhum dado encontrado pro ano — não abre relatório vazio, orienta a falar com a administração.
        mostrarErroRelatorioIR();
        return;
      }

      const janela = window.open('', '_blank');
      janela.document.write(`
        <html><head><title>Relatório IR ${anoAnterior}</title><link rel="stylesheet" href="css/style.css"></head>
        <body style="padding:24px;font-family:sans-serif;">
          <div style="text-align:center;margin-bottom:20px;">
            <h2>${config?.razao_social || 'Gregório | Meu Lar Imóveis'}</h2>
            <p>CNPJ: ${config?.cnpj || '—'}</p>
            <h3>Relatório de repasses para fins de Imposto de Renda</h3>
            <p>Proprietário(s): <strong>${proprietarios.map((p) => p.nome).join(' e ')}</strong></p>
            <p>Ano-calendário: ${anoAnterior} (janeiro a dezembro)</p>
          </div>
          ${blocos.join('')}
          <h2 style="text-align:right;margin-top:20px;border-top:2px solid #0F2747;padding-top:10px;">Total repassado em ${anoAnterior}: ${fmtMoney(totalGeral)}</h2>
          <p style="font-size:.75rem;color:#666;margin-top:16px;">Relatório gerado automaticamente. Não substitui orientação de um contador.</p>
        </body></html>
      `);
      janela.document.close();
      janela.focus();
      setTimeout(() => janela.print(), 300);

      btn.disabled = false;
      btn.textContent = `Gerar relatório de ${anoAnterior}`;
    } catch (err) {
      console.error('Erro ao gerar relatório de IR:', err);
      mostrarErroRelatorioIR();
    }
  });
}

// Se algo der errado ao montar o relatório (erro de conexão, dado faltando etc.), em vez de travar
// silenciosamente ou abrir um relatório quebrado, orienta o proprietário a chamar a administração.
function mostrarErroRelatorioIR() {
  const wrap = $('#irStatusWrap');
  const numeroWhats = '5541995476193';
  const mensagem = encodeURIComponent('Olá! Tive um problema ao gerar meu relatório de Imposto de Renda no Portal do Proprietário e preciso de ajuda.');
  wrap.innerHTML = `
    <div>
      <strong>Não foi possível gerar o relatório.</strong>
      <span class="portal-item-sub">Pode ter sido uma falha pontual. Entre em contato com a administração pelo WhatsApp que resolvemos rápido pra você.</span>
    </div>
    <a class="btn btn-primary btn-sm" href="https://wa.me/${numeroWhats}?text=${mensagem}" target="_blank" rel="noopener">Falar no WhatsApp (41) 99547-6193</a>
  `;
}

async function carregarImoveis(proprietarios) {
  const pessoaIds = proprietarios.map((p) => p.id);
  const nomeporId = Object.fromEntries(proprietarios.map((p) => [p.id, p.nome]));
  const mostrarDono = proprietarios.length > 1;

  const { data: imoveis } = await supabase
    .from('imoveis')
    .select('*')
    .in('proprietario_id', pessoaIds)
    .eq('finalidade', 'locacao')
    .eq('status', 'alugado')
    .order('criado_em', { ascending: false });

  const list = $('#imoveisList');
  $('#statImoveis').textContent = imoveis ? imoveis.length : '0';

  if (!imoveis || imoveis.length === 0) {
    list.innerHTML = '<p class="empty-state">Nenhum imóvel vinculado ao seu cadastro ainda.</p>';
    return;
  }

  list.innerHTML = imoveis.map(im => `
    <div class="portal-item">
      <div>
        ${mostrarDono ? `<span class="portal-dono-tag">${nomeporId[im.proprietario_id] || 'Proprietário'}</span>` : ''}
        <strong>${im.titulo || im.codigo || 'Imóvel'}</strong>
        <span class="portal-item-sub">${[im.endereco, im.bairro, im.cidade].filter(Boolean).join(', ') || 'Endereço não informado'}</span>
      </div>
      <div class="portal-item-right">
        <span class="status-pill status-${im.status}">${(im.status || '').replace('_', ' ')}</span>
        <span class="portal-item-value">${im.finalidade === 'locacao' ? fmtMoney(im.valor_locacao) + '/mês' : fmtMoney(im.valor_venda)}</span>
      </div>
    </div>
  `).join('');
}

// Repasses: o navegador recebe SÓ o que o proprietário pode ver (imóvel, aluguel e o valor do repasse,
// já líquido) — o cálculo roda no banco (função portal_proprietario_repasses). Nada de nome do inquilino,
// taxa de administração, multas, juros, descontos, créditos ou ajustes chega até aqui.
const fmtDataBR = (d) => d ? new Date(d + 'T00:00:00').toLocaleDateString('pt-BR') : '—';

function celulaRepasse(l) {
  if (l.situacao === 'repassado') return `<strong>${fmtMoney(Number(l.repasse_valor))}</strong>`;
  if (l.situacao === 'previsto') return `<strong>${fmtMoney(Number(l.repasse_valor))}</strong> <span class="portal-tag-previsto">Previsto</span>`;
  if (l.situacao === 'aguardando') return '<span class="portal-repasse-aviso">Aguardando pagamento</span>';
  return '<span class="portal-repasse-aviso">Sem repasse neste mês</span>';
}

async function carregarRepasses(proprietarios) {
  const mostrarDono = proprietarios.length > 1;
  const wrap = $('#repassesWrap');

  const { data: linhas, error } = await supabase.rpc('portal_proprietario_repasses');
  if (error) {
    console.error('Erro ao carregar repasses:', error);
    wrap.innerHTML = '<p class="empty-state">Não foi possível carregar seus repasses agora. Tente novamente em instantes.</p>';
    $('#statContratosAtivos').textContent = '—';
    $('#statUltimoRepasse').textContent = '—';
    return;
  }

  // agrupa por contrato, mantendo a ordem (imóvel, mês mais recente primeiro)
  const contratos = [];
  const porContrato = {};
  (linhas || []).forEach((l) => {
    if (!porContrato[l.contrato_id]) {
      porContrato[l.contrato_id] = { ...l, meses: [] };
      contratos.push(porContrato[l.contrato_id]);
    }
    porContrato[l.contrato_id].meses.push(l);
  });

  $('#statContratosAtivos').textContent = contratos.length;

  if (!contratos.length) {
    wrap.innerHTML = '<p class="empty-state">Nenhum contrato de locação ativo encontrado para o seu cadastro.</p>';
    $('#statUltimoRepasse').textContent = '—';
    return;
  }

  // "Último repasse": o mais recente já efetivado
  const efetivados = (linhas || []).filter((l) => l.situacao === 'repassado' && l.repasse_data).sort((a, b) => (a.repasse_data < b.repasse_data ? 1 : -1));
  $('#statUltimoRepasse').textContent = efetivados.length ? fmtMoney(Number(efetivados[0].repasse_valor)) : '—';

  wrap.innerHTML = contratos.map((c) => `
    <div class="portal-contract-block">
      ${mostrarDono ? `<span class="portal-dono-tag">${c.dono_nome || 'Proprietário'}</span>` : ''}
      <h3>${c.imovel_codigo || 'Imóvel'}</h3>
      <p class="portal-item-sub">${c.imovel_endereco || ''}</p>
      <p class="portal-item-sub"><strong>Aluguel:</strong> ${fmtMoney(Number(c.valor_aluguel))}/mês</p>
      <div class="table-wrap">
        <table class="portal-table">
          <thead><tr><th>Mês</th><th>Aluguel</th><th>Repasse</th><th>Data</th></tr></thead>
          <tbody>${c.meses.map((m) => `
            <tr>
              <td>${fmtMonth(m.referencia)}</td>
              <td>${fmtMoney(Number(m.aluguel_mes))}</td>
              <td>${celulaRepasse(m)}</td>
              <td>${m.situacao === 'repassado' || m.situacao === 'previsto' ? fmtDataBR(m.repasse_data) : '—'}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `).join('');
}

function mostrarErroLogin(msg) {
  const el = $('#loginError');
  el.textContent = msg;
  el.hidden = false;
}

$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('#loginBtn');
  btn.disabled = true;
  btn.textContent = 'Entrando...';
  $('#loginError').hidden = true;

  const email = $('#login-email').value.trim();
  const password = $('#login-senha').value;

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  btn.disabled = false;
  btn.textContent = 'Entrar';

  if (error) {
    mostrarErroLogin('E-mail ou senha inválidos.');
    return;
  }
  await carregarPessoaEDashboard(data.session);
});

$('#forgotBtn').addEventListener('click', () => {
  $('#loginForm').hidden = true;
  $('#forgotForm').hidden = false;
});
$('#backToLoginBtn').addEventListener('click', () => {
  $('#forgotForm').hidden = true;
  $('#loginForm').hidden = false;
});
$('#forgotForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('#forgot-email').value.trim();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: window.location.origin + '/portal-proprietario'
  });
  const fb = $('#forgotFeedback');
  fb.hidden = false;
  fb.textContent = error ? 'Não foi possível enviar o link. Confira o e-mail digitado.' : 'Link enviado! Confira seu e-mail.';
});

$('#logoutBtn').addEventListener('click', async () => {
  await supabase.auth.signOut();
  window.location.reload();
});

// ==== Trocar senha (pelo botão no dashboard, ou automaticamente ao chegar pelo link de "Esqueci minha senha") ====
function abrirModalTrocarSenha() {
  $('#trocarSenhaErro').hidden = true;
  $('#nova-senha-1').value = '';
  $('#nova-senha-2').value = '';
  $('#trocarSenhaOverlay').hidden = false;
}
$('#trocarSenhaBtn').addEventListener('click', abrirModalTrocarSenha);
$('#cancelarTrocarSenha').addEventListener('click', () => { $('#trocarSenhaOverlay').hidden = true; });

$('#trocarSenhaForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const erroEl = $('#trocarSenhaErro');
  erroEl.hidden = true;

  const senha1 = $('#nova-senha-1').value;
  const senha2 = $('#nova-senha-2').value;
  if (senha1 !== senha2) {
    erroEl.textContent = 'As senhas digitadas são diferentes.';
    erroEl.hidden = false;
    return;
  }

  const btn = e.target.querySelector('button[type="submit"]');
  btn.disabled = true;
  btn.textContent = 'Salvando...';

  const { error } = await supabase.auth.updateUser({ password: senha1 });

  btn.disabled = false;
  btn.textContent = 'Salvar nova senha';

  if (error) {
    erroEl.textContent = 'Não foi possível trocar a senha: ' + error.message;
    erroEl.hidden = false;
    return;
  }

  $('#trocarSenhaOverlay').hidden = true;
  alert('Senha alterada com sucesso!');
});

// Quando o proprietário clica no link de "Esqueci minha senha" recebido por e-mail, o Supabase abre
// uma sessão temporária de recuperação e dispara este evento — abre direto o modal de nova senha,
// em vez de simplesmente cair no dashboard sem trocar nada.
supabase.auth.onAuthStateChange((event, session) => {
  if (event === 'PASSWORD_RECOVERY') {
    carregarPessoaEDashboard(session).then(abrirModalTrocarSenha);
  }
});

init();
