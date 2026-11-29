import Link from 'next/link';
import { db } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { stageLabels } from '@/lib/production';
import type { Prisma } from '@/generated/prisma/client';
import { ActionLink, MetricCard, StatusRow } from '@/components/ui-elements';

export default async function ProductionOverview({ searchParams }: { searchParams: Promise<{ team?: string; executor?: string; client?: string; from?: string; to?: string }> }) {
  const user = await requireUser();
  if (user.role !== 'OWNER') return <section className="card"><h1>لوحة الإدارة</h1><p>هذه الصفحة للإدارة فقط</p></section>;
  const filters = await searchParams;
  const from = filters.from ? new Date(`${filters.from}T00:00:00`) : null;
  const to = filters.to ? new Date(`${filters.to}T23:59:59`) : null;
  const where: Prisma.ProjectWhereInput = {
    ...(filters.team ? { teamId: filters.team } : {}),
    ...(filters.executor ? { executorId: filters.executor } : {}),
    ...(filters.client ? { clientId: filters.client } : {}),
    ...(from && !isNaN(from.getTime()) || to && !isNaN(to.getTime()) ? { createdAt: {
      ...(from && !isNaN(from.getTime()) ? { gte: from } : {}),
      ...(to && !isNaN(to.getTime()) ? { lte: to } : {}),
    } } : {}),
  };
  const [projects, teams, executors, clients] = await Promise.all([
    db.project.findMany({ where, select: {
      id: true, title: true, stage: true, teamId: true, executorId: true, clientId: true,
      paused: true, cancelledAt: true, dueAt: true, productionStartedAt: true, completedAt: true, deliveredAt: true,
      pauses: { select: { reason: true, justified: true, startedAt: true, endedAt: true } },
      revisions: { select: { kind: true } },
      client: { include: { lead: { select: { name: true } } } },
    }, orderBy: { createdAt: 'desc' } }),
    db.team.findMany({ select: { id: true, name: true } }),
    db.user.findMany({ where: { role: 'EXECUTION' }, select: { id: true, name: true } }),
    db.client.findMany({ include: { lead: { select: { name: true } } } }),
  ]);
  const now = new Date();
  const active = projects.filter(project => !project.cancelledAt && project.stage !== 'COMPLETED');
  const late = active.filter(project => project.productionStartedAt && project.dueAt && project.dueAt < now && !project.paused);
  const awaitingApproval = active.filter(project => ['WAITING_APPROVAL', 'CLIENT_PREVIEW'].includes(project.stage));
  const complete = projects.filter(project => project.completedAt);
  const withDue = complete.filter(project => project.dueAt);
  const onTime = withDue.filter(project => project.completedAt!.getTime() <= project.dueAt!.getTime() + project.pauses.filter(pause => pause.justified).reduce((sum, pause) => sum + Math.max(0, (pause.endedAt ?? project.completedAt!).getTime() - pause.startedAt.getTime()), 0));
  const reasonCount = new Map<string, number>();
  for (const project of projects) for (const pause of project.pauses) reasonCount.set(pause.reason, (reasonCount.get(pause.reason) ?? 0) + 1);
  const delivered = projects.filter(project => project.deliveredAt);
  const correctionCount = projects.reduce((count, project) => count + project.revisions.filter(revision => revision.kind === 'CORRECTION').length, 0);

  return <div className="report-page production-report">
    <header className="page-heading"><div><span className="eyebrow">الإنتاج</span><h1>تقرير الإنتاج</h1><p className="muted">كل رقم محسوب من المشاريع المطابقة للفلاتر</p></div><ActionLink href="/projects">فتح الأعمال</ActionLink></header>
    <form action="/production-overview" className="search-form report-filter-grid" aria-label="فلاتر تقرير الإنتاج">
      <label>من<input type="date" name="from" defaultValue={filters.from}/></label>
      <label>إلى<input type="date" name="to" defaultValue={filters.to}/></label>
      <label>الفريق<select name="team" defaultValue={filters.team ?? ''}><option value="">الكل</option>{teams.map(team => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label>
      <label>المنفذ<select name="executor" defaultValue={filters.executor ?? ''}><option value="">الكل</option>{executors.map(executor => <option key={executor.id} value={executor.id}>{executor.name}</option>)}</select></label>
      <label>العميل<select name="client" defaultValue={filters.client ?? ''}><option value="">الكل</option>{clients.map(client => <option key={client.id} value={client.id}>{client.lead.name}</option>)}</select></label>
      <button type="submit">تطبيق الفلاتر</button>
    </form>
    <div className="stats report-stats">
      <MetricCard label="كل المشاريع" value={projects.length} quiet={!projects.length}/>
      <MetricCard label="مكتملة ومقبولة" value={complete.length} quiet={!complete.length}/>
      <MetricCard label="الالتزام بالموعد" value={`${withDue.length ? Math.round(onTime.length / withDue.length * 100) : 0}%`} note={`${onTime.length.toLocaleString('en-US')} من ${withDue.length.toLocaleString('en-US')} مشروع مكتمل له موعد`} quiet={!withDue.length}/>
      <MetricCard label="جولات تصحيح أخطاء" value={correctionCount} quiet={!correctionCount}/>
    </div>

    <section className="report-attention" aria-labelledby="production-attention-title">
      <div className="report-section-heading"><div><h2 id="production-attention-title">تحتاج متابعة الآن</h2><p>الأعمال المتأخرة وما ينتظر الاعتماد</p></div></div>
      <div className="report-primary-grid">
        <section className="card report-panel"><div className="report-section-heading"><h3>أعمال متأخرة <span className="report-count">{late.length.toLocaleString('en-US')}</span></h3></div>
          {late.slice(0, 5).map(project => <div className="report-project-row" key={project.id}><Link href={`/projects/${project.id}`}>{project.title}</Link><small>{project.client.lead.name} · {project.dueAt?.toLocaleDateString('ar-EG-u-nu-latn')}</small></div>)}
          {!late.length && <p className="empty">لا توجد أعمال متأخرة</p>}
          {late.length > 5 && <details className="report-more"><summary>عرض بقية الأعمال المتأخرة ({(late.length - 5).toLocaleString('en-US')})</summary>{late.slice(5).map(project => <div className="report-project-row" key={project.id}><Link href={`/projects/${project.id}`}>{project.title}</Link><small>{project.client.lead.name} · {project.dueAt?.toLocaleDateString('ar-EG-u-nu-latn')}</small></div>)}</details>}
        </section>
        <section className="card report-panel"><div className="report-section-heading"><h3>بانتظار الاعتماد <span className="report-count">{awaitingApproval.length.toLocaleString('en-US')}</span></h3></div>
          {awaitingApproval.slice(0, 5).map(project => <div className="report-project-row" key={project.id}><Link href={`/projects/${project.id}`}>{project.title}</Link><small>{project.client.lead.name} · {stageLabels[project.stage]}</small></div>)}
          {!awaitingApproval.length && <p className="empty">لا توجد أعمال تنتظر الاعتماد</p>}
          {awaitingApproval.length > 5 && <details className="report-more"><summary>عرض بقية الأعمال ({(awaitingApproval.length - 5).toLocaleString('en-US')})</summary>{awaitingApproval.slice(5).map(project => <div className="report-project-row" key={project.id}><Link href={`/projects/${project.id}`}>{project.title}</Link><small>{project.client.lead.name} · {stageLabels[project.stage]}</small></div>)}</details>}
        </section>
      </div>
    </section>

    <section className="card report-panel" aria-labelledby="stages-title">
      <div className="report-section-heading"><div><h2 id="stages-title">توزيع مراحل العمل</h2><p>افتح المرحلة لرؤية أعمالها</p></div></div>
      <div className="report-status-grid">
        {Object.entries(stageLabels).map(([stage, label]) => <StatusRow key={stage} label={label} value={projects.filter(project => project.stage === stage && !project.cancelledAt).length} href={`/projects?stage=${stage}`}/>)}
      </div>
    </section>

    <div className="report-details-grid">
      <details className="card report-disclosure"><summary>أداء الفرق والمنفذين <small>توزيع الأعمال في الفترة المحددة</small></summary>
        <div className="report-split">
          <section><h3>أداء الفرق</h3>{teams.map(team => <div className="report-line" key={team.id}><strong dir="ltr">{projects.filter(project => project.teamId === team.id).length.toLocaleString('en-US')}</strong><span>{team.name}</span><small>مشروع</small></div>)}{!teams.length && <p className="empty">لا توجد فرق</p>}</section>
          <section><h3>العمل الجاري لكل منفذ</h3>{executors.map(executor => <div className="report-line" key={executor.id}><strong dir="ltr">{active.filter(project => project.executorId === executor.id).length.toLocaleString('en-US')}</strong><span>{executor.name}</span><small>جارٍ</small></div>)}{!executors.length && <p className="empty">لا يوجد منفذون</p>}</section>
        </div>
      </details>
      <details className="card report-disclosure"><summary>سجل التسليم والتوقف <small>تفاصيل تاريخية للمتابعة</small></summary>
        <div className="report-split">
          <section><h3>سجل التسليم</h3>{delivered.map(project => <div className="report-line" key={project.id}><Link href={`/projects/${project.id}`}>{project.title}</Link><small>{project.deliveredAt?.toLocaleDateString('ar-EG-u-nu-latn')}</small></div>)}{!delivered.length && <p className="empty">لا توجد أعمال مسلمة</p>}</section>
          <section><h3>أسباب التوقف</h3>{[...reasonCount].map(([reason, count]) => <div className="report-line" key={reason}><strong dir="ltr">{count.toLocaleString('en-US')}</strong><span>{reason}</span></div>)}{!reasonCount.size && <p className="empty">لا توجد حالات توقف</p>}</section>
        </div>
      </details>
    </div>
  </div>;
}
