import { useState } from 'react';
import type { Client } from '@dabaran/shared';
import styles from '@/styles/CRM.module.css';

const MAX_MATCHES = 8;

/**
 * Searchable client picker (Figma W03).
 * Typing clears the current selection; picking a result sets it.
 */
export function ClientTypeahead({
  clients,
  onSelect,
}: {
  clients: Client[];
  /** Called with the chosen client id, or '' when the user edits the text again. */
  onSelect: (clientId: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);

  const matches = query.trim()
    ? clients
        .filter(c => `${c.legalName} ${c.brandName}`.toLowerCase().includes(query.toLowerCase()))
        .slice(0, MAX_MATCHES)
    : [];

  return (
    <div className={styles.relative}>
      <label className={styles.fieldLabel}>
        Client *
        <input
          autoComplete="off"
          required
          value={query}
          onChange={e => {
            setQuery(e.target.value);
            onSelect('');
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          placeholder="Search client by company or brand"
        />
      </label>

      {open && (
        <div className={styles.clientDropdown}>
          {matches.map(c => (
            <button
              type="button"
              key={c.id}
              onClick={() => {
                onSelect(c.id);
                setQuery(c.legalName);
                setOpen(false);
              }}
            >
              <strong>{c.legalName}</strong>
              <small>Brand: {c.brandName}</small>
            </button>
          ))}
          {!matches.length && (
            <p>
              {query.trim()
                ? 'No clients match your search.'
                : 'Type a company or brand name to search.'}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
