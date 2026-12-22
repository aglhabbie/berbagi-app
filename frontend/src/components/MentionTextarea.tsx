"use client";

import { ChangeEvent, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { apiRequest } from "@/lib/api";
import type { UserProfile } from "@/lib/types";

type MentionTextareaProps = {
  id: string;
  label: string;
  value: string;
  maxLength: number;
  placeholder: string;
  required?: boolean;
  session: Session;
  onChange: (value: string) => void;
};

export default function MentionTextarea({ id, label, value, maxLength, placeholder, required = false, session, onChange }: MentionTextareaProps) {
  const [results, setResults] = useState<UserProfile[]>([]);
  const [lookupError, setLookupError] = useState("");
  const [token, setToken] = useState<{ start: number; end: number; query: string } | null>(null);

  useEffect(() => {
    if (!token?.query) {
      setResults([]);
      setLookupError("");
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      apiRequest<{ users: UserProfile[] }>(`/api/users?q=${encodeURIComponent(token.query)}`, session)
        .then(({ users }) => {
          if (!active) return;
          setResults(users);
          setLookupError("");
        })
        .catch(() => {
          if (!active) return;
          setResults([]);
          setLookupError("Saran pengguna belum dapat dimuat. Periksa koneksi lalu coba lagi.");
        });
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [token, session]);

  const onInput = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const nextValue = event.target.value;
    onChange(nextValue);
    const cursor = event.target.selectionStart;
    const match = nextValue.slice(0, cursor).match(/(?:^|\s)@([a-z0-9._-]{1,24})$/i);
    if (!match) {
      setToken(null);
      setLookupError("");
      return;
    }
    const query = match[1];
    setToken({ start: cursor - query.length - 1, end: cursor, query });
  };

  const chooseUser = (person: UserProfile) => {
    if (!token) return;
    const nextValue = `${value.slice(0, token.start)}@${person.username} ${value.slice(token.end)}`;
    onChange(nextValue);
    setToken(null);
    setResults([]);
    setLookupError("");
  };

  return (
    <div className="mention-field">
      <label className="field-label" htmlFor={id}>{label}</label>
      <textarea id={id} className="title-input text-area" maxLength={maxLength} value={value} onChange={onInput} placeholder={placeholder} required={required} />
      {token && results.length > 0 && <div className="mention-suggestions" role="listbox" aria-label="Pengguna yang dapat ditandai">
        {results.map((person) => <button type="button" key={person.userId} onMouseDown={(event) => event.preventDefault()} onClick={() => chooseUser(person)}>
          <span className="avatar">{person.avatarUrl ? <img src={person.avatarUrl} alt="" /> : person.displayName.slice(0, 1).toUpperCase()}</span>
          <span><strong>{person.displayName}</strong><small>@{person.username}</small></span>
        </button>)}
      </div>}
      {token && lookupError && <p className="mention-error" role="status">{lookupError}</p>}
    </div>
  );
}
