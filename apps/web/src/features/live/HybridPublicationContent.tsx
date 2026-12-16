import { BookOpen, ChevronDown, List, Radio } from 'lucide-react';
import type { ReactNode } from 'react';
import type { HybridPublicationPackage } from '@/lib/course-import/contracts/hybrid-publication-package';
import styles from './HybridPublicationWorkspace.module.css';
import live from './Live.module.css';
import panel from './InstructorPanel.module.css';

export function HybridPublicationContent({ publication, sessionAction }: {
  publication: HybridPublicationPackage;
  sessionAction: (sessionId: string, minutes: number, templateTitle?: string) => ReactNode;
}) {
  const { delivery, lessons, session_preparations: preparations } = publication;
  const lessonTitles = new Map(delivery.curriculum.flatMap(module =>
    module.lessons.map(lesson => [lesson.lesson_id, lesson.title] as const)));
  const academyLessons = new Map(lessons.map(lesson => [lesson.lesson_id, lesson]));
  const sessions = new Map(delivery.sessions.map(session => [session.session_id, session]));

  return <>
    <section className={`${live.panel} ${styles.section}`} aria-label="Recorrido">
      <h3 className={panel.heading}><List aria-hidden="true" /> Recorrido</h3>
      <ol className={styles.stack}>
        {delivery.route.map(segment => {
          const asynchronous = segment.kind === 'ASYNCHRONOUS';
          const session = asynchronous ? undefined : sessions.get(segment.session_id);
          const title = asynchronous ? segment.title : session?.title;
          const minutes = asynchronous ? segment.minutes : session?.minutes;
          const coverage = asynchronous ? segment.lesson_ids.map(lesson_id => ({ lesson_id, review: false })) : session?.coverage ?? [];
          return <li key={asynchronous ? segment.segment_id : segment.session_id}>
            <details className={styles.disclosure}>
              <summary>
                <span className={styles.disclosureTitle}>
                  <span className={live.badge}>{asynchronous ? 'Academy' : 'Hub'}</span>
                  <span>{title}</span>
                </span>
                <span className={styles.disclosureMeta}>
                  <span>{minutes} min</span>
                  <ChevronDown size={17} aria-hidden="true" />
                </span>
              </summary>
              <ul className={styles.bullets}>
                {coverage.map(({ lesson_id, review }) => <li key={lesson_id}>
                  {lessonTitles.get(lesson_id)}{review ? ' · Repaso' : ''}
                </li>)}
              </ul>
            </details>
          </li>;
        })}
      </ol>
    </section>

    <section className={`${live.panel} ${styles.section}`} aria-label="Contenido de Academy">
      <h3 className={panel.heading}><BookOpen aria-hidden="true" /> Contenido de Academy</h3>
      <div className={styles.stack}>
        {delivery.curriculum.map(module => {
          const moduleLessons = module.lessons.flatMap(({ lesson_id, title }) => {
            const lesson = academyLessons.get(lesson_id);
            return lesson ? [{ title, lesson }] : [];
          });
          if (!moduleLessons.length) return null;
          return <details key={module.module_id} className={styles.disclosure}>
            <summary>
              <span>{module.title}</span>
              <span className={styles.disclosureMeta}>
                <span>{moduleLessons.length} {moduleLessons.length === 1 ? 'lección' : 'lecciones'}</span>
                <ChevronDown size={17} aria-hidden="true" />
              </span>
            </summary>
            <div className={styles.nested}>
              {moduleLessons.map(({ title, lesson }) => <details key={lesson.lesson_id} className={styles.disclosure}>
                <summary>
                  <span>{title}</span>
                  <span className={styles.disclosureMeta}>
                    <span>{Math.ceil(lesson.duration_seconds / 60)} min</span>
                    <ChevronDown size={17} aria-hidden="true" />
                  </span>
                </summary>
                <div className={styles.disclosureBody}>
                  {lesson.summary && <p>{lesson.summary}</p>}
                  <p className={live.muted}>Video · {lesson.video.provider === 'file' ? 'Archivo privado' : lesson.video.provider === 'youtube' ? 'YouTube' : 'Vimeo'}</p>
                  {lesson.activities.length > 0 && <div>
                    <h4>Actividades</h4>
                    <ul className={styles.bullets}>{lesson.activities.map(activity => <li key={activity.id}>{activity.title}</li>)}</ul>
                  </div>}
                  {lesson.attachments.length > 0 && <div>
                    <h4>Adjuntos</h4>
                    <ul className={styles.bullets}>{lesson.attachments.map(attachment => <li key={attachment.id}>{attachment.title}</li>)}</ul>
                  </div>}
                </div>
              </details>)}
            </div>
          </details>;
        })}
      </div>
    </section>

    <section className={`${live.panel} ${styles.section}`} aria-label="Preparación de las sesiones">
      <h3 className={panel.heading}><Radio aria-hidden="true" /> Preparación de las sesiones</h3>
      <div className={styles.stack}>
        {preparations.map(({ session_id, template }) => {
          const session = sessions.get(session_id);
          return <section key={session_id} className={styles.session}>
            <header>
              <h4>{session?.title}</h4>
              <span className={live.muted}>{template.preparation.minutes} min</span>
            </header>
            <details className={styles.disclosure}>
              <summary><span>Ver preparación y documentos</span><ChevronDown size={17} aria-hidden="true" /></summary>
              <div className={styles.disclosureBody}>
                <ol className={styles.bullets}>
                  {template.preparation.blocks.map(block => <li key={block.id}>{block.purpose} · {block.minutes} min</li>)}
                </ol>
                {template.preparation.documents?.map(document => <details key={document.id} className={styles.disclosure}>
                  <summary><span>{document.title}</span><ChevronDown size={17} aria-hidden="true" /></summary>
                  <div className={styles.disclosureBody}>
                    {document.reason && <p>{document.reason}</p>}
                    {[...document.participant_sections, ...document.facilitator_sections].map((section, index) => <div key={index}>
                      <strong>{section.heading}</strong>
                      <p className={styles.documentBody}>{section.body}</p>
                    </div>)}
                  </div>
                </details>)}
              </div>
            </details>
            {sessionAction(session_id, template.preparation.minutes, session?.title)}
          </section>;
        })}
      </div>
    </section>
  </>;
}
