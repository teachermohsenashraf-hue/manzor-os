import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { formatMinor } from '@/lib/commerce';
import { ActionLink, MetricCard, StatusRow } from '@/components/ui-elements';

const earningKindLabels: Record<string, string> = { COMMUNICATION: 'تواصل', EXECUTION: 'تنفيذ' };
const earningStatusLabels: Record<string, string> = {
  PENDING: 'بانتظار الاعتماد', EARNED: 'مكتسب', PAYABLE: 'جاهز للصرف', PAID: 'مصروف', ADJUSTED: 'مسوّى',
};
const refundStatusLabels: Record<string, string> = {
  APPROVED: 'معتمدة ولم ترسل', EXECUTED: 'أرسلت وتنتظر البنك', CONFIRMED: 'أكدها البنك',
};

export default async function FinanceOverview() {
  const user = await requireUser();
  if (user.role !== 'OWNER') notFound();

  const [totals, pending, recent, rules, fxTotals, fxRecent, earnings, confirmedPayouts, clients, teams, employees, development, paidDevelopmentExpenses, lateProjects, reviewProjects, subscriptions, recognizedRevenue, refunds] = await Promise.all([
    db.receipt.groupBy({ by: ['currency'], _sum: { grossMinor: true, feeMinor: true, netMinor: true }, _count: { _all: true } }),
    db.paymentClaim.count({ where: { status: 'PENDING' } }),
    db.receipt.findMany({ take: 20, orderBy: { receivedAt: 'desc' }, include: { order: { select: { id: true, title: true } } } }),
    db.financialRule.findMany({ orderBy: [{ code: 'asc' }, { version: 'desc' }] }),
    db.fxReceipt.aggregate({ _sum: { paidSarMinor: true, netEgpMinor: true, grossEgpMinor: true, feeEgpMinor: true }, _count: { _all: true } }),
    db.fxReceipt.findMany({ take: 20, orderBy: { receivedAt: 'desc' }, include: { order: { select: { title: true } } } }),
    db.employeeEarning.groupBy({ by: ['kind', 'status'], _sum: { amountMinor: true }, _count: { _all: true } }),
    db.employeePayout.aggregate({ where: { status: 'CONFIRMED' }, _sum: { amountMinor: true }, _count: { _all: true } }),
    db.client.findMany({ select: { id: true, lead: { select: { name: true } } }, orderBy: { convertedAt: 'desc' }, take: 500 }),
    db.team.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    db.user.findMany({ where: { role: { in: ['COMMUNICATION', 'EXECUTION'] } }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    db.developmentAllocation.aggregate({ _sum: { amountMinor: true } }),
    db.expense.aggregate({ where: { category: 'DEVELOPMENT', status: 'PAID' }, _sum: { amountMinor: true } }),
    db.project.count({ where: { dueAt: { lt: new Date() }, completedAt: null, cancelledAt: null } }),
    db.project.count({ where: { stage: 'INTERNAL_REVIEW', cancelledAt: null } }),
    db.subscription.groupBy({ by: ['status'], _count: { _all: true }, where: { status: { in: ['ACTIVE', 'PENDING'] } } }),
    db.revenueRecognition.groupBy({ by: ['currency'], _sum: { amountMinor: true }, _count: { _all: true } }),
    db.refundOrder.groupBy({ by: ['status'], _sum: { amountMinor: true }, _count: { _all: true } }),
  ]);
  const accounts = await db.ledgerAccount.findMany({
    where: { code: { in: ['CASH', 'CUSTOMER_ADVANCES', 'EARNINGS_PAYABLE', 'ACCOUNTS_PAYABLE', 'DEVELOPMENT_RESERVE', 'DEVELOPMENT_CASH', 'FX_CLEARING'] } },
    select: { id: true, code: true, currency: true },
  });
  const balances = accounts.length
    ? await db.ledgerPosting.groupBy({ by: ['accountId'], where: { accountId: { in: accounts.map(account => account.id) } }, _sum: { debitMinor: true, creditMinor: true } })
    : [];
  const balance = (code: string, currency: string, creditSide = false) => {
    const account = accounts.find(row => row.code === code && row.currency === currency);
    const sum = balances.find(row => row.accountId === account?.id)?._sum;
    return creditSide ? (sum?.creditMinor ?? 0n) - (sum?.debitMinor ?? 0n) : (sum?.debitMinor ?? 0n) - (sum?.creditMinor ?? 0n);
  };
  const pendingRules = rules.filter(rule => rule.status === 'PENDING').length;
  const receiptCount = totals.reduce((sum, row) => sum + row._count._all, 0) + fxTotals._count._all;
  const activeSubscriptions = subscriptions.find(row => row.status === 'ACTIVE')?._count._all ?? 0;
  const pendingSubscriptions = subscriptions.find(row => row.status === 'PENDING')?._count._all ?? 0;

  return <div className="report-page finance-report">
    <header className="page-heading">
      <div><span className="eyebrow">الإدارة المالية</span><h1>التفاصيل المالية</h1><p className="muted">التحصيل والإيراد المكتسب والربح القابل للتوزيع أرقام مختلفة، ولا يُجمع الجنيه مع الريال</p></div>
      <nav className="action-links" aria-label="الصفحات المالية"><ActionLink href="/finance/earnings">مستحقات الفريق</ActionLink><ActionLink href="/finance/expenses">المصروفات والتطوير</ActionLink></nav>
    </header>

    <section aria-labelledby="finance-attention-title">
      <div className="report-section-heading"><div><h2 id="finance-attention-title">ما يحتاج متابعة</h2><p>المؤشرات التي تتطلب تحققًا أو قرارًا</p></div></div>
      <div className="stats report-stats">
        <MetricCard label="إثباتات تنتظر التحقق" value={pending} quiet={!pending} attention={pending > 0}/>
        <MetricCard label="قواعد تنتظر قرارًا" value={pendingRules} quiet={!pendingRules} attention={pendingRules > 0}/>
        <MetricCard label="تحصيلات معتمدة" value={receiptCount} quiet={!receiptCount}/>
      </div>
    </section>

    <div className="report-primary-grid">
      <section className="card report-panel" aria-labelledby="revenue-title">
        <div className="report-section-heading"><div><span className="eyebrow">من السجلات المعتمدة</span><h2 id="revenue-title">التحصيل والإيراد</h2></div></div>
        <div className="report-subsection">
          <h3>إيراد محاسبي مثبت</h3>
          <div className="report-amount-grid">
            {recognizedRevenue.map(row => <div className="report-amount" key={row.currency}><span>{row.currency === 'EGP' ? 'أعمال مصر' : row.currency === 'SAR' ? 'أعمال السعودية' : row.currency}</span><strong dir="ltr">{formatMinor(row._sum.amountMinor ?? 0n, row.currency)}</strong><small>{row._count._all.toLocaleString('en-US')} عمل معتمد</small></div>)}
            {!recognizedRevenue.length && <p className="empty">لم يُثبت إيراد بعد</p>}
          </div>
          <p className="muted report-note">القيم من قيود الأعمال الفردية المقبولة، ولا تعني وجود ربح مؤهل للتوزيع</p>
        </div>
        <div className="report-subsection">
          <h3>تحصيل مباشر حسب العملة</h3>
          {totals.map(row => <div className="report-line" key={row.currency}><strong dir="ltr">{formatMinor(row._sum.netMinor ?? 0n, row.currency)}</strong><span>صافي التحصيل</span><small>إجمالي {formatMinor(row._sum.grossMinor ?? 0n, row.currency)} · رسوم {formatMinor(row._sum.feeMinor ?? 0n, row.currency)}</small></div>)}
          {!totals.length && <p className="empty">لا توجد تحصيلات مباشرة</p>}
        </div>
        <div className="report-subsection">
          <h3>تحويلات السعودية إلى الجنيه</h3>
          {fxTotals._count._all > 0 ? <div className="report-pair">
            <div><span>سُدد من الاتفاقات</span><strong dir="ltr">{formatMinor(fxTotals._sum.paidSarMinor ?? 0n, 'SAR')}</strong></div>
            <div><span>دخل الحساب فعليًا</span><strong dir="ltr">{formatMinor(fxTotals._sum.netEgpMinor ?? 0n, 'EGP')}</strong></div>
          </div> : <p className="empty">لا توجد تحويلات مؤكدة</p>}
          {fxTotals._count._all > 0 && <p className="muted report-note">الرسوم المعروفة {formatMinor(fxTotals._sum.feeEgpMinor ?? 0n, 'EGP')} · لا يشمل العمليات التي لم تُعرف رسومها</p>}
        </div>
      </section>

      <aside className="stack">
        <section className="card report-panel" aria-labelledby="commitments-title">
          <div className="report-section-heading"><div><span className="eyebrow">التزامات ومخصصات</span><h2 id="commitments-title">ما يرتبط بالصرف</h2></div><ActionLink href="/finance/earnings">الكشوف</ActionLink></div>
          {earnings.map(row => <div className="report-line" key={`${row.kind}-${row.status}`}><strong dir="ltr">{formatMinor(row._sum.amountMinor ?? 0n, 'EGP')}</strong><span>{earningKindLabels[row.kind] ?? row.kind} · {earningStatusLabels[row.status] ?? row.status}</span></div>)}
          {!earnings.length && <p className="empty">لا توجد مستحقات مسجلة</p>}
          <div className="report-line"><strong dir="ltr">{formatMinor(confirmedPayouts._sum.amountMinor ?? 0n, 'EGP')}</strong><span>دفعات تأكد خروجها</span></div>
        </section>
        <section className="card report-panel" aria-labelledby="development-title">
          <div className="report-section-heading"><div><h2 id="development-title">مخصص التطوير</h2></div><ActionLink href="/finance/expenses">المصروفات</ActionLink></div>
          <div className="report-pair">
            <div><span>المخصص المسجل</span><strong dir="ltr">{formatMinor(development._sum.amountMinor ?? 0n, 'EGP')}</strong></div>
            <div><span>مصروفات تطوير مدفوعة</span><strong dir="ltr">{formatMinor(paidDevelopmentExpenses._sum.amountMinor ?? 0n, 'EGP')}</strong></div>
          </div>
          <p className="muted report-note">المخصص يشمل المحجوز والممول، ولا يمثل رصيدًا نقديًا متاحًا</p>
        </section>
      </aside>
    </div>

    <section className="card report-panel" aria-labelledby="finance-operations-title">
      <div className="report-section-heading"><div><h2 id="finance-operations-title">متابعة التشغيل المرتبطة بالمالية</h2><p>حالة الأعمال والاشتراكات في نفس نطاق التقرير</p></div><ActionLink href="/production-overview">تقرير الإنتاج</ActionLink></div>
      <div className="report-status-grid">
        <StatusRow label="مشروعات متأخرة" value={lateProjects} href="/projects"/>
        <StatusRow label="تنتظر المراجعة الداخلية" value={reviewProjects} href="/projects?stage=INTERNAL_REVIEW"/>
        <StatusRow label="اشتراكات نشطة" value={activeSubscriptions} href="/subscriptions"/>
        <StatusRow label="اشتراكات تنتظر التفعيل" value={pendingSubscriptions} href="/subscriptions"/>
      </div>
    </section>

    <div className="report-details-grid">
      <details className="card report-disclosure"><summary>أرصدة دفتر الحسابات <small>أرصدة حسب العملة وليست نقدية حرة</small></summary>
        <div className="report-ledger-grid">
          <div><span>نقدية مسجلة</span><strong dir="ltr">{formatMinor(balance('CASH', 'EGP'), 'EGP')}</strong></div>
          <div><span>دفعات عملاء معلقة</span><strong dir="ltr">{formatMinor(balance('CUSTOMER_ADVANCES', 'EGP', true), 'EGP')}</strong><small dir="ltr">{formatMinor(balance('CUSTOMER_ADVANCES', 'SAR', true), 'SAR')}</small></div>
          <div><span>مستحقات عاملين</span><strong dir="ltr">{formatMinor(balance('EARNINGS_PAYABLE', 'EGP', true), 'EGP')}</strong></div>
          <div><span>مصروفات مستحقة</span><strong dir="ltr">{formatMinor(balance('ACCOUNTS_PAYABLE', 'EGP', true), 'EGP')}</strong></div>
          <div><span>مخصص تطوير مسجل</span><strong dir="ltr">{formatMinor(balance('DEVELOPMENT_RESERVE', 'EGP', true), 'EGP')}</strong></div>
          <div><span>نقدية تطوير محجوزة</span><strong dir="ltr">{formatMinor(balance('DEVELOPMENT_CASH', 'EGP'), 'EGP')}</strong></div>
          <div><span>مقاصة تحويل معلقة</span><strong dir="ltr">{formatMinor(balance('FX_CLEARING', 'SAR'), 'SAR')}</strong><small dir="ltr">{formatMinor(balance('FX_CLEARING', 'EGP', true), 'EGP')}</small></div>
        </div>
        <p className="muted report-note">هذه أرصدة فعلية حسب العملة، وليست نقدية حرة أو صافي ربح</p>
      </details>
      <details className="card report-disclosure"><summary>الاستردادات والقواعد <small>قرارات وتسويات استثنائية</small></summary>
        <div className="report-subsection"><h3>أوامر الاسترداد</h3>{refunds.map(row => <div className="report-line" key={row.status}><strong dir="ltr">{formatMinor(row._sum.amountMinor ?? 0n, 'EGP')}</strong><span>{refundStatusLabels[row.status] ?? row.status}</span><small>{row._count._all.toLocaleString('en-US')} أمر</small></div>)}{!refunds.length && <p className="empty">لا توجد أوامر استرداد</p>}</div>
        <div className="report-subsection"><h3>حالة القواعد المالية</h3>{rules.map(rule => <div className="report-line" key={rule.id}><strong>{rule.status === 'APPROVED' ? 'معتمدة' : 'تحتاج قرارًا'}</strong><span>{rule.code}</span><small>النسخة {rule.version.toLocaleString('en-US')}</small></div>)}{!rules.length && <p className="empty">لم تطبق ترحيلات القواعد بعد</p>}</div>
      </details>
      <details className="card report-disclosure"><summary>أحدث الحركات <small>التحصيلات المباشرة والتحويلات</small></summary>
        <div className="report-subsection"><h3>التحصيلات المباشرة</h3>{recent.map(receipt => <div className="report-line" key={receipt.id}><Link href={`/orders/${receipt.orderId}`}>{receipt.order.title}</Link><strong dir="ltr">{formatMinor(receipt.grossMinor, receipt.currency)}</strong><small>{receipt.settlementRef}</small></div>)}{!recent.length && <p className="empty">لا توجد حركة بعد</p>}</div>
        <div className="report-subsection"><h3>تحويلات السعودية</h3>{fxRecent.map(row => <div className="report-line" key={row.id}><Link href={`/orders/${row.orderId}`}>{row.order.title}</Link><strong dir="ltr">{formatMinor(row.paidSarMinor, 'SAR')} ← {formatMinor(row.netEgpMinor, 'EGP')}</strong><small>{row.transferRef}</small></div>)}{!fxRecent.length && <p className="empty">لا توجد تحويلات</p>}</div>
      </details>
      <details className="card report-disclosure"><summary>تصدير كشف CSV <small>اختر النوع والفترة والفلاتر عند الحاجة</small></summary>
        <form action="/finance/reports" method="get" className="stack report-grid">
          <label>نوع الكشف<select name="type"><option value="receipts">تحصيلات العملاء والطلبات</option><option value="earnings">مستحقات الموظفين</option><option value="payouts">أوامر الصرف</option><option value="expenses">المصروفات</option><option value="development">صندوق التطوير</option><option value="cashflow">حركات النقدية</option></select></label>
          <label>من تاريخ<input type="date" name="from"/></label><label>إلى تاريخ<input type="date" name="to"/></label>
          <label>السوق<select name="market"><option value="">الكل</option><option value="EG">مصر</option><option value="SA">السعودية</option></select></label>
          <label>العملة<select name="currency"><option value="">الكل</option><option value="EGP">EGP</option><option value="SAR">SAR</option></select></label>
          <label>العميل<select name="clientId"><option value="">الكل</option>{clients.map(client => <option key={client.id} value={client.id}>{client.lead.name}</option>)}</select></label>
          <label>الفريق<select name="teamId"><option value="">الكل</option>{teams.map(team => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label>
          <label>الموظف للمستحقات<select name="employeeId"><option value="">الكل</option>{employees.map(employee => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</select></label>
          <button type="submit">تنزيل الكشف</button>
        </form>
        <p className="muted report-note">كشف النقدية يقبل التاريخ والعملة فقط، والقيم بأصغر وحدة نقدية ولا تجمع العملات المختلفة، والحقول النصية محمية من صيغ الجداول</p>
      </details>
    </div>
    <div className="notice report-caution"><strong>الأرباح والتوزيعات غير متاحة</strong><span>توزيع الاشتراكات وفروق الصرف وتسويات الاسترداد لم تُحسم، لذلك لا يوجد مبلغ معتمد للتوزيع</span></div>
  </div>;
}
