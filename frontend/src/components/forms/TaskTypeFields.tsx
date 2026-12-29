import {
  LINK_BUILDING_TYPES,
  SEO_TASK_TYPES,
  type LinkBuildingType,
  type TaskType,
} from '@dabaran/shared';
import styles from '@/styles/CRM.module.css';

/**
 * SEO task type, and for link building which kind of link. Shown only on SEO projects.
 * Picking a type with no task name yet fills the name in (it can still be changed).
 */
export function TaskTypeFields({
  type,
  subtype,
  onChange,
}: {
  type: TaskType | null;
  subtype: LinkBuildingType | null;
  onChange: (type: TaskType | null, subtype: LinkBuildingType | null) => void;
}) {
  return (
    <div className={styles.formRow}>
      <label className={styles.fieldLabel}>
        SEO task type
        <select
          value={type ?? ''}
          onChange={e => {
            const next = (e.target.value || null) as TaskType | null;
            onChange(next, next === 'link_building' ? subtype : null);
          }}
        >
          <option value="">Not set</option>
          {SEO_TASK_TYPES.map(t => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </label>
      {type === 'link_building' ? (
        <label className={styles.fieldLabel}>
          Link type
          <select
            value={subtype ?? ''}
            onChange={e => onChange(type, (e.target.value || null) as LinkBuildingType | null)}
          >
            <option value="">Not set</option>
            {LINK_BUILDING_TYPES.map(t => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <span />
      )}
    </div>
  );
}

/** The words a type gives a new task's name: "Guest post", "Keyword research"… */
export function taskTypeName(type: TaskType | null, subtype: LinkBuildingType | null): string {
  const sub = LINK_BUILDING_TYPES.find(t => t.value === subtype)?.label;
  if (sub) return sub === 'PR' ? 'PR link' : sub;
  return SEO_TASK_TYPES.find(t => t.value === type)?.label ?? '';
}
