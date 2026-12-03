import { useEffect, useState } from 'react';
import '../styles/people.css';

// Who sent a ticket, with a link to email them — for prefab and admin, so a
// question or a heads-up is one click away. Names and addresses come from
// /api/people (prefab and admin only) and are kept for a few minutes, so a
// screen full of tickets asks once.
export interface Person { username: string; name: string; email: string; }

const KEEP_MS = 5 * 60 * 1000;
let cache: { at: number; list: Promise<Person[]> } | null = null;

function loadPeople(): Promise<Person[]> {
  if (cache && Date.now() - cache.at < KEEP_MS) return cache.list;
  const list = fetch('/api/people', { credentials: 'same-origin' })
    .then(r => (r.ok ? r.json() : { people: [] }))
    .then(d => (Array.isArray(d?.people) ? d.people as Person[] : []))
    .catch(() => [] as Person[]);
  cache = { at: Date.now(), list };
  return list;
}

// `enabled` is false for a foreman: they can't read the list and don't need it.
export function usePeople(enabled = true): Person[] {
  const [people, setPeople] = useState<Person[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    loadPeople().then(p => { if (live) setPeople(p); });
    return () => { live = false; };
  }, [enabled]);
  return people;
}

// The account behind a ticket: by username when the ticket has one (anything
// sent since emails were added), otherwise by display name — but only when
// exactly one account has that name.
export function findPerson(people: Person[], name: string, username?: string): Person | null {
  if (username) {
    const p = people.find(x => x.username === username);
    if (p) return p;
  }
  const same = people.filter(x => x.name === name);
  return same.length === 1 ? same[0] : null;
}

export const shortName = (name: string) => name.replace(/ — .*$/, '');

// "R. Alvarez" and, when there is one, their email as a link. `subject` names
// the ticket so the email starts out on topic.
// `compact` shows the link as just "Email" where there is little room.
export function Submitter({ people, name, username, subject, stacked = false, compact = false }: {
  people: Person[]; name: string; username?: string; subject: string; stacked?: boolean; compact?: boolean;
}) {
  const p = findPerson(people, name, username);
  const email = p?.email || '';
  return (
    <span className={'submitter' + (stacked ? ' stacked' : '') + (compact ? ' compact' : '')}>
      <span className="submitter-name">{shortName(name)}</span>
      {email && (
        <a className="submitter-mail" href={`mailto:${email}?subject=${encodeURIComponent(subject)}`}
          title={`Email ${shortName(name)} (${email}) about ${subject}`} onClick={e => e.stopPropagation()}>
          {compact ? 'Email' : email}
        </a>
      )}
    </span>
  );
}
