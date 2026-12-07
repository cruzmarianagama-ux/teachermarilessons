const FINANCE_BUCKET = "student-finance";
const financeMoney = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const financeMonth = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
const financeKinds = { mensalidade: "Mensalidade", avulsa: "Aula avulsa", ajuste: "Ajuste" };
const financeLabels = {
  emitir: "A emitir", pendente: "Aguardando pagamento", informado: "Aguardando confirmação",
  pago: "Pago", vencido: "Vencido",
};
const financeMethods = { boleto: "Boleto", pix: "Pix" };
const financeModes = { individual: "Individual", dupla: "Dupla", grupo: "Grupo" };

function financeToday() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

function financePeriod(row) {
  return (row.competencia || row.vencimento).slice(0, 7);
}

function financePeriodLabel(month) {
  const label = financeMonth.format(new Date(month + "-01T00:00:00Z"));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function financeStatus(row, today) {
  if (row.status === "pago" || row.status === "informado") return row.status;
  if (row.vencimento < today) return "vencido";
  if (row.metodo_pagamento === "boleto" && !row.boleto_path && !row.boleto_url) return "emitir";
  return "pendente";
}

function financeStatusLabel(row, today) {
  const status = financeStatus(row, today);
  if (status === "pago" && row.pago_em) return "Pago em " + formatarDataBR(row.pago_em);
  return financeLabels[status];
}

function financeTotals(rows, paidInPeriod, today) {
  const totals = { charged: 0, paid: 0, open: 0, overdue: 0, toConfirm: 0, cash: 0, undated: 0 };
  for (const row of rows) {
    const cents = Math.round(Number(row.valor) * 100);
    totals.charged += cents;
    if (row.status === "pago") {
      totals.paid += cents;
      if (!row.pago_em) totals.undated += 1;
    } else {
      totals.open += cents;
      if (row.status === "informado") totals.toConfirm += cents;
      else if (row.vencimento < today) totals.overdue += cents;
    }
  }
  totals.cash = paidInPeriod.reduce((sum, row) => sum + Math.round(Number(row.valor) * 100), 0);
  return totals;
}

function FinanceAdminSummary({ month, totalsByMonth, onMonthChange, disableMonthChange }) {
  const year = month.slice(0, 4);
  const totals = totalsByMonth[month];
  const format = cents => financeMoney.format(cents / 100);
  return <section aria-label="Resumo mensal" className="finance-overview">
    <div className="finance-overview-totals">
      <div className="finance-overview-charges">
        <h3>Cobranças de {financePeriodLabel(month).toLocaleLowerCase("pt-BR")}</h3>
        <dl>
          <div><dt>Total lançado</dt><dd>{format(totals.charged)}</dd></div>
          <div><dt>Já recebido</dt><dd>{format(totals.paid)}</dd></div>
          <div><dt>A receber</dt><dd>{format(totals.open)}</dd></div>
        </dl>
      </div>
      <div className="finance-overview-cash">
        <h3>Caixa</h3>
        <dl><div><dt>Entrou no mês</dt><dd>{format(totals.cash)}</dd></div></dl>
        <span>Por data de pagamento</span>
      </div>
    </div>
    <dl className="finance-summary-details">
      <div><dt>Vencido</dt><dd>{format(totals.overdue)}</dd></div>
      <div><dt>A confirmar</dt><dd>{format(totals.toConfirm)}</dd></div>
    </dl>
    {totals.undated > 0 && <p className="finance-note">
      {totals.undated === 1 ? "Há 1 pagamento confirmado sem data de recebimento." : `Há ${totals.undated} pagamentos confirmados sem data de recebimento.`} Complete a data na cobrança para incluir o valor no caixa.
    </p>}
    <details className="finance-year">
      <summary>Ver mês a mês em {year}</summary>
      <div className="finance-table-wrap" tabIndex={0} role="region" aria-label={`Totais mensais de ${year}`}>
        <table>
          <thead><tr><th scope="col">Mês</th><th scope="col">Total lançado</th><th scope="col">Já recebido</th><th scope="col">A receber</th><th scope="col">Entrou no mês</th></tr></thead>
          <tbody>
            {Object.entries(totalsByMonth).map(([period, values]) => <tr key={period} aria-current={period === month ? "true" : undefined}>
              <th scope="row"><button type="button" disabled={disableMonthChange} onClick={() => onMonthChange(period)}>{financePeriodLabel(period)}</button></th>
              <td>{format(values.charged)}</td><td>{format(values.paid)}</td><td>{format(values.open)}</td><td>{format(values.cash)}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </details>
  </section>;
}

function financeOwnedBy(student) {
  const personal = "student_id.eq." + student.id;
  return student.turma_id
    ? personal + ",and(student_id.is.null,turma_id.eq." + student.turma_id + ")"
    : personal;
}

function financeResult(result) {
  if (result.error) throw result.error;
  return result.data;
}

function financeAmount(value) {
  const raw = String(value).trim().replace(",", ".");
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(raw) || Number(raw) <= 0) {
    throw new Error("Informe um valor maior que zero, com até duas casas decimais.");
  }
  return Number(raw);
}

async function financeUpload(studentId, file, bucket = FINANCE_BUCKET) {
  if (!file) return null;
  if (file.size > 10 * 1024 * 1024 || await file.slice(0, 5).text() !== "%PDF-") {
    throw new Error("Selecione um PDF válido de até 10 MB.");
  }
  const path = studentId + "/" + crypto.randomUUID() + ".pdf";
  financeResult(await supabase.storage.from(bucket).upload(path, file, { contentType: "application/pdf" }));
  return path;
}

async function financeRemoveFiles(paths, bucket = FINANCE_BUCKET) {
  const existing = paths.filter(Boolean);
  if (!existing.length) return;
  try {
    financeResult(await supabase.storage.from(bucket).remove(existing));
  } catch (error) {
    console.error("Falha ao remover arquivo substituído", error);
  }
}

async function financeOpenFile(path, bucket = FINANCE_BUCKET, filename) {
  const data = financeResult(await supabase.storage.from(bucket).createSignedUrl(path, 120, filename ? { download: filename } : undefined));
  const link = document.createElement("a");
  link.href = data.signedUrl;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.click();
}

function FinanceStatus({ row, today }) {
  return <span className="finance-status" data-status={financeStatus(row, today)}>{financeStatusLabel(row, today)}</span>;
}

function FinanceDocuments({ row, onError }) {
  const open = (action) => action().catch(() => onError("Não foi possível abrir o arquivo. Atualize a página e tente novamente."));
  const hasBoleto = row.metodo_pagamento === "boleto" && (row.boleto_path || row.boleto_url);
  const canDownload = row.boleto_path || (row.boleto_url?.startsWith(SUPABASE_URL + "/storage/v1/object/") && row.boleto_url.includes("/boletos/"));
  return <div className="finance-actions">
    {hasBoleto && <button type="button" onClick={() => open(() => row.boleto_path ? financeOpenFile(row.boleto_path) : abrirBoletoHub(row.boleto_url))}>Abrir boleto</button>}
    {hasBoleto && canDownload && <button type="button" onClick={() => open(() => row.boleto_path
      ? financeOpenFile(row.boleto_path, FINANCE_BUCKET, "boleto.pdf") : abrirBoletoHub(row.boleto_url, true))}>Baixar boleto</button>}
    {row.status === "pago" && row.recibo_path &&
      <button type="button" onClick={() => open(() => financeOpenFile(row.recibo_path))}>Abrir recibo</button>}
    {row.comprovante_path && <button type="button" onClick={() => open(() => financeOpenFile(row.comprovante_path, "comprovantes"))}>Ver comprovante</button>}
  </div>;
}

function FinanceStudent({ student, rows, dark, onReport }) {
  const [plan, setPlan] = React.useState(null);
  const [pix, setPix] = React.useState(null);
  const [confirmId, setConfirmId] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const [error, setError] = React.useState("");
  React.useEffect(() => {
    let active = true;
    supabase.from("student_finance_plans").select("*").eq("student_id", student.id).maybeSingle()
      .then(result => {
        const data = financeResult(result);
        if (active) setPlan(data);
      }).catch(() => { if (active) setError("Não foi possível carregar seu plano."); });
    return () => { active = false; };
  }, [student.id]);

  const today = financeToday();
  const sorted = [...rows].sort((a, b) => b.vencimento.localeCompare(a.vencimento));
  const thisMonth = today.slice(0, 7);
  const monthly = sorted.filter(row => financePeriod(row) === thisMonth &&
    (row.tipo_cobranca === "mensalidade" || row.tipo_cobranca === null));
  const current = monthly.find(row => row.status !== "pago") || monthly[0] ||
    [...sorted].reverse().find(row => row.vencimento >= today && row.status === "pendente");
  async function showPix(row) {
    setError("");
    setCopied(false);
    if (pix?.id === row.id) { setPix(null); return; }
    const config = await carregarPixConfig(true);
    if (!config?.chave) { setError("Os dados do Pix ainda não estão disponíveis. Fale com a Teacher Mari."); return; }
    setPix({ id: row.id, ...config });
  }
  async function report(row) {
    setBusy(true);
    setError("");
    try {
      financeResult(await supabase.rpc("informar_pagamento", { p_billing_id: row.id, p_comprovante_path: null }));
      onReport(row.id);
      setConfirmId(null);
    } catch (error) {
      setError(error.message || "Não foi possível informar o pagamento.");
    } finally {
      setBusy(false);
    }
  }
  function paymentActions(row) {
    return <React.Fragment>
      <FinanceDocuments row={row} onError={setError} />
      {row.status === "pendente" && <React.Fragment>
        {row.recusado_em && <p className="finance-note">Não identificamos esse pagamento. Confira e informe novamente se já pagou.</p>}
        {row.metodo_pagamento === "boleto" && !row.boleto_path && !row.boleto_url &&
          <p className="finance-note">Boleto disponível em breve.</p>}
        <div className="finance-actions">
          {row.metodo_pagamento === "pix" &&
            <button type="button" onClick={() => showPix(row)}>{pix?.id === row.id ? "Ocultar dados do Pix" : "Ver dados do Pix"}</button>}
          <button type="button" onClick={() => setConfirmId(row.id)}>Já paguei</button>
        </div>
        {pix?.id === row.id && <div className="finance-inset">
          {pix.nome && <p><strong>{pix.nome}</strong></p>}
          <p>{pix.chave}</p>
          <button type="button" onClick={async () => {
            const ok = await copiarTexto(pix.chave);
            setCopied(ok);
            if (!ok) setError("Não foi possível copiar automaticamente. Selecione a chave Pix acima para copiar.");
          }}>{copied ? "Chave copiada" : "Copiar chave Pix"}</button>
        </div>}
        {confirmId === row.id && <div className="finance-inset">
          <p>Você já pagou {financeMoney.format(row.valor)} referente a {row.mes}?</p>
          <div className="finance-actions">
            <button type="button" className="finance-primary" disabled={busy} onClick={() => report(row)}>Confirmar</button>
            <button type="button" disabled={busy} onClick={() => setConfirmId(null)}>Cancelar</button>
          </div>
        </div>}
      </React.Fragment>}
    </React.Fragment>;
  }

  return <section className="finance finance-student" data-dark={dark}>
    {error && <p role="alert">{error}</p>}
    {current && <article className="finance-hero">
      <div className="finance-spread">
        <h2>{current.mes}</h2>
        <FinanceStatus row={current} today={today} />
      </div>
      <strong className="finance-amount">{financeMoney.format(current.valor)}</strong>
      <p>Vencimento em {formatarDataBR(current.vencimento)} · {financeMethods[current.metodo_pagamento]}</p>
      {paymentActions(current)}
    </article>}
    <section>
      <h2>Histórico de pagamentos</h2>
      {!sorted.length && <p className="finance-note">Nenhuma cobrança cadastrada.</p>}
      {sorted.map(row => <article key={row.id} className="finance-card">
        <div className="finance-spread">
          <strong>{row.mes}</strong>
          <FinanceStatus row={row} today={today} />
        </div>
        <p>{financeMoney.format(row.valor)} · Vencimento em {formatarDataBR(row.vencimento)} · {financeMethods[row.metodo_pagamento]}</p>
        {row.id !== current?.id && paymentActions(row)}
      </article>)}
    </section>
    <section>
      <h2>Meu plano</h2>
      {plan ? <article className="finance-card">
        <dl className="finance-grid">
          <div><dt>Modalidade</dt><dd>{financeModes[plan.modalidade]}</dd></div>
          <div><dt>Frequência semanal</dt><dd>{plan.frequencia}</dd></div>
          <div><dt>Mensalidade do plano</dt><dd>{financeMoney.format(plan.mensalidade)}</dd></div>
        </dl>
        {plan.planejamento_path && <div className="finance-actions"><button type="button" onClick={() =>
          financeOpenFile(plan.planejamento_path).catch(() => setError("Não foi possível abrir seu planejamento."))}>Abrir Planejamento de Aulas (PDF)</button></div>}
      </article> : <p className="finance-note">Seu planejamento será exibido quando a Teacher Mari cadastrá-lo.</p>}
    </section>
  </section>;
}

async function financeSaveCharge(original, student, form, files) {
  const amount = financeAmount(form.valor);
  const label = form.mes.trim() || financeKinds[form.tipo] + " · " + financePeriodLabel(form.month);
  let url = form.boletoUrl.trim() || null;
  if (form.metodo !== "boleto" || files.boleto) url = null;
  if (url && url !== original?.boleto_url) {
    let parsed;
    try { parsed = new URL(url); } catch { throw new Error("Informe um link HTTPS válido para o boleto."); }
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) throw new Error("Informe um link HTTPS válido para o boleto.");
    url = parsed.href;
  }
  if (form.pagoEm > financeToday()) throw new Error("A data de pagamento deve ser hoje ou uma data anterior.");

  const studentId = original ? original.student_id : student.id;
  const added = [];
  let legacyPath;
  let saved;
  try {
    if (!studentId && files.boleto && original?.turma_id) {
      legacyPath = await financeUpload(original.turma_id, files.boleto, "boletos");
      url = supabase.storage.from("boletos").getPublicUrl(legacyPath).data.publicUrl;
    } else if (files.boleto) {
      if (!studentId) throw new Error("Associe a cobrança a um aluno ou a uma turma para anexar um boleto.");
      added[0] = await financeUpload(studentId, files.boleto);
    }
    if (files.recibo) added[1] = await financeUpload(studentId, files.recibo);
    const record = {
      mes: label, competencia: form.month + "-01", tipo_cobranca: form.tipo || null,
      vencimento: form.vencimento, valor: amount, metodo_pagamento: form.metodo,
      boleto_url: url,
      boleto_path: form.metodo === "boleto" && !url ? added[0] || original?.boleto_path || null : null,
      recibo_path: added[1] || original?.recibo_path || null,
      status: form.status, pago_em: form.status === "pago" ? form.pagoEm || null : null,
    };
    if (form.status !== "informado" && form.status !== original?.status) record.recusado_em = null;
    if (form.status === "pendente" && original?.status === "pago") record.informado_em = null;
    if (original) {
      saved = financeResult(await supabase.from("billing").update(record).eq("id", original.id)
        .eq("finance_revision", original.finance_revision).select().maybeSingle());
      if (!saved) throw new Error("Esta cobrança mudou enquanto você editava. Feche o formulário, atualize e tente novamente.");
    } else {
      saved = financeResult(await supabase.from("billing").insert({ ...record, student_id: studentId }).select().single());
    }
  } catch (error) {
    await financeRemoveFiles(added);
    await financeRemoveFiles([legacyPath], "boletos");
    if (error.code === "23505") throw new Error("Já existe uma mensalidade individual para esse aluno nesse mês.");
    throw error;
  }
  await financeRemoveFiles([original?.boleto_path, original?.recibo_path]
    .filter(path => path && path !== saved.boleto_path && path !== saved.recibo_path));
  return saved;
}

function FinanceChargeForm({ row, student, month, onSave, onCancel, onRefresh }) {
  const [form, setForm] = React.useState(() => ({
    mes: row?.mes || "", month: row ? financePeriod(row) : month, tipo: row ? row.tipo_cobranca || "" : "mensalidade",
    valor: row?.valor ?? "", vencimento: row?.vencimento || month + "-05",
    metodo: row?.metodo_pagamento || "boleto", boletoUrl: row?.boleto_url || "",
    status: row?.status || "pendente", pagoEm: row?.pago_em || "",
  }));
  const [files, setFiles] = React.useState({});
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const update = (field, value) => setForm(current => ({ ...current, [field]: value }));

  React.useEffect(() => {
    if (row) return;
    let active = true;
    supabase.from("student_finance_plans").select("mensalidade").eq("student_id", student.id).maybeSingle()
      .then(result => {
        const plan = financeResult(result);
        if (active && plan) setForm(current => ({ ...current, valor: current.valor || plan.mensalidade }));
      }).catch(() => { if (active) setError("Não foi possível consultar o valor do plano. Você pode informar o valor da cobrança."); });
    return () => { active = false; };
  }, [row, student?.id]);

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await financeSaveCharge(row, student, form, { ...files, boleto: form.metodo === "boleto" ? files.boleto : null });
      onSave(form.month);
    } catch (error) {
      setError(error.message || "Não foi possível salvar a cobrança.");
    } finally {
      setBusy(false);
    }
  }

  return <form className="finance-card" onSubmit={save}>
    <h3>{row ? "Editar cobrança" : "Nova cobrança"} · {student?.nome || "Cobrança da turma"}</h3>
    {error && <p role="alert">{error}</p>}
    <fieldset disabled={busy}>
      <div className="finance-grid">
        <label>Mês de referência<input type="month" required value={form.month} onChange={e => {
          const value = e.target.value;
          setForm(current => ({ ...current, month: value, vencimento: row ? current.vencimento : value ? value + "-05" : "" }));
        }} /></label>
        <label>Tipo<select required={!row || !!row.tipo_cobranca} value={form.tipo} onChange={e => update("tipo", e.target.value)}>
          {row && !row.tipo_cobranca && <option value="">Cobrança anterior</option>}
          {Object.entries(financeKinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        <label>Descrição (opcional)<input maxLength={120} value={form.mes} onChange={e => update("mes", e.target.value)} /></label>
        <label>Valor (R$)<input required inputMode="decimal" value={form.valor} onChange={e => update("valor", e.target.value)} /></label>
        <label>Vencimento<input type="date" required value={form.vencimento} onChange={e => update("vencimento", e.target.value)} /></label>
        <label>Forma de pagamento<select value={form.metodo} onChange={e => update("metodo", e.target.value)}>
          {Object.entries(financeMethods).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        <label>Situação<select value={form.status} onChange={e => {
          const status = e.target.value;
          setForm(current => ({
            ...current, status,
            pagoEm: status === "pago" ? current.pagoEm || (row?.status === "pago" ? "" : financeToday()) : "",
          }));
        }}>
          <option value="pendente">Pendente</option>
          {row?.status === "informado" && <option value="informado">Aguardando confirmação</option>}
          <option value="pago">Pago</option>
        </select></label>
        {form.status === "pago" && <label>Data do pagamento<input type="date" max={financeToday()} value={form.pagoEm} onChange={e => update("pagoEm", e.target.value)} /></label>}
        {form.metodo === "boleto" && <React.Fragment>
          <label>Link do boleto (HTTPS)<input type="url" value={form.boletoUrl} disabled={!!files.boleto} onChange={e => update("boletoUrl", e.target.value)} /></label>
          {(!row || row.student_id || row.turma_id) && <label>{row?.boleto_path || row?.boleto_url ? "Substituir boleto (PDF)" : "Anexar boleto (PDF)"}
            <input type="file" accept="application/pdf,.pdf" onChange={e => setFiles(current => ({ ...current, boleto: e.target.files[0] }))} />
          </label>}
        </React.Fragment>}
        {(!row || row.student_id) && form.status === "pago" &&
          <label>{row?.recibo_path ? "Substituir recibo (PDF)" : "Anexar recibo (PDF)"}
            <input type="file" accept="application/pdf,.pdf" onChange={e => setFiles(current => ({ ...current, recibo: e.target.files[0] }))} />
          </label>}
      </div>
      <div className="finance-actions">
        <button type="submit" className="finance-primary">{busy ? "Salvando..." : "Salvar cobrança"}</button>
        <button type="button" onClick={onCancel}>Cancelar</button>
        {error && row && <button type="button" onClick={onRefresh}>Recarregar cobranças</button>}
      </div>
    </fieldset>
  </form>;
}

function FinancePlanForm({ student, onCancel, onSave }) {
  const [original, setOriginal] = React.useState(undefined);
  const [form, setForm] = React.useState({ modalidade: student.turmas?.modalidade || "individual",
    frequencia: student.turmas?.frequencia || "", mensalidade: "" });
  const [file, setFile] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const update = (field, value) => setForm(current => ({ ...current, [field]: value }));

  React.useEffect(() => {
    let active = true;
    supabase.from("student_finance_plans").select("*").eq("student_id", student.id).maybeSingle()
      .then(result => {
        const row = financeResult(result);
        if (!active) return;
        setOriginal(row);
        if (row) setForm({ modalidade: row.modalidade, frequencia: row.frequencia, mensalidade: row.mensalidade });
      }).catch(() => { if (active) setError("Não foi possível carregar o planejamento e a mensalidade."); });
    return () => { active = false; };
  }, [student.id]);

  async function save(event) {
    event.preventDefault();
    if (original === undefined) return;
    setError("");
    setBusy(true);
    let path;
    try {
      const amount = financeAmount(form.mensalidade);
      const frequency = form.frequencia.trim();
      if (!frequency) throw new Error("Informe a frequência semanal.");
      path = await financeUpload(student.id, file);
      const record = { modalidade: form.modalidade, frequencia: frequency, mensalidade: amount,
        planejamento_path: path || original?.planejamento_path || null, revision: crypto.randomUUID() };
      const table = supabase.from("student_finance_plans");
      const comparison = original
        ? table.update(record).eq("student_id", student.id).eq("revision", original.revision)
        : table.insert({ ...record, student_id: student.id });
      const saved = financeResult(await comparison.select("student_id").maybeSingle());
      if (!saved) throw new Error("Este plano mudou enquanto você editava. Feche e reabra o formulário.");
    } catch (error) {
      await financeRemoveFiles([path]);
      setError(error.code === "23505" ? "O plano já foi cadastrado. Feche e reabra o formulário." : error.message);
      setBusy(false);
      return;
    }
    if (path) await financeRemoveFiles([original?.planejamento_path]);
    onSave();
  }

  return <form className="finance-card" onSubmit={save}>
    <h3>Plano de {student.nome}</h3>
    {error && <p role="alert">{error}</p>}
    {original === undefined && !error && <p role="status">Carregando plano...</p>}
    <fieldset disabled={busy || original === undefined}>
      <div className="finance-grid">
        <label>Modalidade<select value={form.modalidade} onChange={e => update("modalidade", e.target.value)}>
          {Object.entries(financeModes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        <label>Frequência semanal<input required maxLength={60} value={form.frequencia} onChange={e => update("frequencia", e.target.value)} placeholder="Ex. 2 aulas por semana" /></label>
        <label>Mensalidade do plano (R$)<input required inputMode="decimal" value={form.mensalidade} onChange={e => update("mensalidade", e.target.value)} /></label>
        <label>{original?.planejamento_path ? "Substituir Planejamento de Aulas (PDF)" : "Anexar Planejamento de Aulas (PDF)"}
          <input type="file" accept="application/pdf,.pdf" onChange={e => setFile(e.target.files[0])} />
        </label>
      </div>
      <div className="finance-actions">
        <button className="finance-primary" type="submit">{busy ? "Salvando..." : "Salvar plano"}</button>
        {original?.planejamento_path && <button type="button" onClick={() =>
          financeOpenFile(original.planejamento_path).catch(() => setError("Não foi possível abrir o planejamento."))}>Abrir PDF atual</button>}
      </div>
    </fieldset>
    <div className="finance-actions"><button type="button" disabled={busy} onClick={onCancel}>Cancelar</button></div>
  </form>;
}

function FinanceAdmin({ students, scopedStudent, dark, onChanged }) {
  const [month, setMonth] = React.useState(() => financeToday().slice(0, 7));
  const [filter, setFilter] = React.useState("all");
  const [studentId, setStudentId] = React.useState(scopedStudent?.id || "");
  const [version, setVersion] = React.useState(0);
  const [loaded, setLoaded] = React.useState(null);
  const [form, setForm] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [statusMessage, setStatusMessage] = React.useState("");

  const student = scopedStudent || students.find(item => item.id === studentId);
  const today = financeToday();
  const year = month.slice(0, 4);
  const loadKey = [year, version, scopedStudent?.id, scopedStudent?.turma_id].join(":");
  const loading = loaded?.key !== loadKey;
  const rows = loading ? [] : loaded.rows || [];

  React.useEffect(() => {
    let active = true;
    const start = year + "-01-01";
    const end = (Number(year) + 1) + "-01-01";
    lerPaginasHub("billing", query => {
      const byReference = `and(competencia.gte.${start},competencia.lt.${end}),and(competencia.is.null,vencimento.gte.${start},vencimento.lt.${end})`;
      const byReceipt = `and(status.eq.pago,pago_em.gte.${start},pago_em.lt.${end})`;
      const period = `${byReference},${byReceipt}`;
      return query.or(scopedStudent ? `and(or(${period}),or(${financeOwnedBy(scopedStudent)}))` : period);
    }).then(rows => {
      if (active) setLoaded({ key: loadKey, rows });
    }).catch(() => {
      if (!active) return;
      setLoaded({ key: loadKey, rows: null });
      setError("Não foi possível carregar as cobranças e os recebimentos.");
    });
    return () => { active = false; };
  }, [loadKey, year, scopedStudent?.id, scopedStudent?.turma_id]);

  function refresh() {
    setError("");
    setVersion(current => current + 1);
  }

  function chargeSaved(savedMonth) {
    setForm(null);
    setMonth(savedMonth);
    setFilter("all");
    refresh();
    onChanged?.();
    setStatusMessage("Cobrança salva.");
  }

  function rowName(row) {
    if (row.student_id) return students.find(item => item.id === row.student_id)?.nome ||
      (scopedStudent?.id === row.student_id ? scopedStudent.nome : "Aluno");
    const names = students.filter(item => item.turma_id === row.turma_id).map(item => item.nome);
    return (names.length ? names.join(" + ") : scopedStudent?.nome || "Turma") + " (cobrança da turma)";
  }

  async function changeRow(row, action) {
    if (action === "recusar" && !window.confirm("Recusar o pagamento informado e reabrir esta cobrança?")) return;
    if (action === "excluir" && !window.confirm("Excluir esta cobrança? Essa ação não pode ser desfeita.")) return;
    setBusy(true);
    setError("");
    setStatusMessage("");
    const table = supabase.from("billing");
    const mutation = action === "excluir" ? table.delete() : table.update(action === "pago"
      ? { status: "pago", pago_em: today, recusado_em: null }
      : { status: "pendente", recusado_em: new Date().toISOString(), informado_em: null, comprovante_path: null });
    try {
      const saved = financeResult(await mutation.eq("id", row.id).eq("finance_revision", row.finance_revision)
        .select("id").maybeSingle());
      if (!saved) throw new Error("Esta cobrança foi alterada. Atualize a lista e tente novamente.");
      if (action === "excluir") await financeRemoveFiles([row.boleto_path, row.recibo_path]);
      if (row.comprovante_path && action !== "pago") {
        await supabase.storage.from("comprovantes").remove([row.comprovante_path]);
      }
      refresh();
      onChanged?.();
      setStatusMessage(action === "excluir" ? "Cobrança excluída." : action === "pago" ? "Pagamento registrado." : "Cobrança reaberta.");
    } catch (error) {
      setError(error.message || "Não foi possível atualizar essa cobrança.");
    } finally {
      setBusy(false);
    }
  }

  const studentRows = rows.filter(row => !student ||
    (row.student_id ? row.student_id === student.id : !!student.turma_id && row.turma_id === student.turma_id));
  const rowsByMonth = new Map();
  const cashByMonth = new Map();
  for (const row of studentRows) {
    const period = financePeriod(row);
    if (!rowsByMonth.has(period)) rowsByMonth.set(period, []);
    rowsByMonth.get(period).push(row);
    if (row.status === "pago" && row.pago_em) {
      const receivedMonth = row.pago_em.slice(0, 7);
      if (!cashByMonth.has(receivedMonth)) cashByMonth.set(receivedMonth, []);
      cashByMonth.get(receivedMonth).push(row);
    }
  }
  const totalsByMonth = Object.fromEntries(Array.from({ length: 12 }, (_, index) => {
    const period = year + "-" + String(index + 1).padStart(2, "0");
    return [period, financeTotals(rowsByMonth.get(period) || [], cashByMonth.get(period) || [], today)];
  }));
  const filtered = (rowsByMonth.get(month) || []).filter(row => filter === "all" || financeStatus(row, today) === filter)
    .sort((a, b) => a.vencimento.localeCompare(b.vencimento) || rowName(a).localeCompare(rowName(b), "pt-BR"));

  function selectMonth(period) {
    if (!period || !/^\d{4}-\d{2}$/.test(period)) return;
    setMonth(period);
    setForm(null);
    setError("");
    setStatusMessage("");
  }

  return <section className="finance finance-admin" data-dark={dark}>
    <h2>Financeiro</h2>
    {error && <p role="alert">{error} <button type="button" onClick={refresh}>Atualizar</button></p>}
    {statusMessage && <p role="status">{statusMessage}</p>}
    <div className="finance-admin-tools">
      <div className="finance-admin-filters">
        <label>Mês de referência<input type="month" disabled={!!form || busy} value={month} onChange={e => selectMonth(e.target.value)} /></label>
        {!scopedStudent && <label>Aluno<select disabled={!!form || busy} value={studentId} onChange={e => { setStudentId(e.target.value); setForm(null); }}>
          <option value="">Todos os alunos</option>
          {students.map(item => <option key={item.id} value={item.id}>{item.nome}</option>)}
        </select></label>}
      </div>
      <div className="finance-actions">
        <button type="button" disabled={!student || busy || !!form} className="finance-primary" onClick={() => { setStatusMessage(""); setForm({ type: "charge" }); }}>Nova cobrança</button>
        <button type="button" disabled={!student || busy || !!form} onClick={() => { setStatusMessage(""); setForm({ type: "plan" }); }}>Editar plano do aluno</button>
      </div>
      {!student && <p className="finance-note">Selecione um aluno para usar Nova cobrança ou Editar plano.</p>}
    </div>
    {!loading && loaded.rows && <FinanceAdminSummary month={month} totalsByMonth={totalsByMonth} onMonthChange={selectMonth}
      disableMonthChange={!!form || busy} />}
    {form?.type === "charge" && <FinanceChargeForm key={form.row?.id || studentId}
      row={form.row} student={form.row ? form.student : student} month={month} onSave={chargeSaved} onCancel={() => setForm(null)}
      onRefresh={() => { setForm(null); refresh(); }} />}
    {form?.type === "plan" && <FinancePlanForm key={student.id} student={student} onCancel={() => setForm(null)} onSave={() => {
      setForm(null); setStatusMessage("Plano salvo.");
    }} />}
    <section className="finance-ledger" aria-labelledby="finance-ledger-title">
      <div className="finance-ledger-heading">
        <h3 id="finance-ledger-title">Cobranças</h3>
        <label>Situação<select value={filter} onChange={e => setFilter(e.target.value)}>
          <option value="all">Todas</option>
          {Object.entries(financeLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
      </div>
      {loading && <p role="status">Carregando cobranças...</p>}
      {!loading && loaded.rows && !filtered.length && <p className="finance-note">Nenhuma cobrança para os filtros escolhidos.</p>}
      {!!filtered.length && <div className="finance-table-wrap" tabIndex={0} role="region" aria-label="Lista de cobranças">
        <table>
          <thead><tr><th scope="col">Aluno e cobrança</th><th scope="col">Vencimento</th><th scope="col">Valor</th><th scope="col">Situação</th><th scope="col">Ações</th></tr></thead>
          <tbody>{filtered.map(row => <tr key={row.id}>
            <th scope="row"><strong>{rowName(row)}</strong><span>{row.mes} · {financeMethods[row.metodo_pagamento]}</span></th>
            <td className="finance-nowrap">{formatarDataBR(row.vencimento)}</td>
            <td className="finance-nowrap">{financeMoney.format(row.valor)}</td>
            <td><FinanceStatus row={row} today={today} /></td>
            <td><div className="finance-row-actions">
              {row.status !== "pago" && <button type="button" disabled={busy || !!form} className="finance-primary"
                onClick={() => changeRow(row, "pago")}>{row.status === "informado" ? "Confirmar pagamento" : "Marcar como pago"}</button>}
              <details>
                <summary aria-label={`Opções de ${rowName(row)} – ${row.mes}`}>Opções</summary>
                <div className="finance-actions">
                  <button type="button" disabled={busy || !!form} onClick={e => {
                    e.currentTarget.closest("details").open = false;
                    setStatusMessage("");
                    setForm({ type: "charge", row, student: students.find(item => item.id === row.student_id) || (row.student_id ? student : null) });
                    requestAnimationFrame(() => document.querySelector(".finance-admin form")?.scrollIntoView({ block: "nearest" }));
                  }}>Editar</button>
                  {row.status === "informado" && <button type="button" disabled={busy || !!form} onClick={() => changeRow(row, "recusar")}>Recusar pagamento</button>}
                  <button type="button" disabled={busy || !!form} onClick={() => changeRow(row, "excluir")}>Excluir</button>
                </div>
                <FinanceDocuments row={row} onError={setError} />
              </details>
            </div></td>
          </tr>)}</tbody>
        </table>
      </div>}
    </section>
  </section>;
}
