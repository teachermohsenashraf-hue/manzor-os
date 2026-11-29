import { db } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { TeamForm, TeamEditForm } from '@/components/crm-forms';
import { CountRow, StatusRow } from '@/components/ui-elements';

export default async function Teams() {
  const user = await requireUser();
  const owner = user.role === 'OWNER';
  const teams = await db.team.findMany({
    where: owner ? {} : user.role === 'COMMUNICATION' ? { communicatorId: user.id } : user.role === 'EXECUTION' ? { executorId: user.id } : { id: '__none__' },
    include: { communicator: { select: { name: true } }, executor: { select: { name: true } }, _count: { select: { leads: true } } },
    orderBy: { createdAt: 'desc' },
  });
  const people = owner ? await db.user.findMany({
    where: { active: true, role: { in: ['OWNER', 'COMMUNICATION', 'EXECUTION'] } },
    select: { id: true, name: true, role: true },
    orderBy: { name: 'asc' },
  }) : [];
  const communicators = people.filter(person => ['OWNER', 'COMMUNICATION'].includes(person.role))
    .map(person => ({ id: person.id, name: person.role === 'OWNER' ? `${person.name} (المالك)` : person.name }));
  const executors = people.filter(person => ['OWNER', 'EXECUTION'].includes(person.role))
    .map(person => ({ id: person.id, name: person.role === 'OWNER' ? `${person.name} (المالك)` : person.name }));

  return <>
    <div className="page-heading"><div><span className="eyebrow">الفرق</span><h1>فرق العمل</h1><p className="muted">مسؤول تواصل ومنفذ لكل فريق، ويمكن للشخص المشاركة في أكثر من فريق</p></div></div>
    <div className="users-grid">
      <section className="card"><h2>الفرق الحالية</h2>
        {teams.length ? teams.map(team => <article className="setting-row" key={team.id}>
          <h3>{team.name} <span className="badge">{team.active ? 'نشط' : 'موقوف'}</span></h3>
          <p>التواصل {team.communicator.name} | التنفيذ {team.executor.name}</p>
          {owner && (team.communicatorId === user.id || team.executorId === user.id) && <small>دورك في هذا الفريق: {[team.communicatorId === user.id ? 'التواصل' : null, team.executorId === user.id ? 'التنفيذ' : null].filter(Boolean).join(' و')}</small>}
          <StatusRow label="العملاء المحتملون" value={team._count.leads} href={`/leads?team=${team.id}`}/>
          <CountRow label="حد الاشتراكات المخطط" value={team.capacityLimit}/>
          {owner && <details><summary>تعديل الفريق</summary><TeamEditForm team={team} communicators={communicators} executors={executors}/></details>}
        </article>) : <p className="empty">لا توجد فرق بعد</p>}
      </section>
      {owner && <aside className="card"><h2>فريق جديد</h2><p className="muted">يمكنك اختيار نفسك للتواصل أو التنفيذ أو كليهما</p><TeamForm communicators={communicators} executors={executors}/></aside>}
    </div>
  </>;
}
