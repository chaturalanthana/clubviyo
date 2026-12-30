import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ListResponse, PlayerDocument } from '@cluberp/shared';
import { Button, DateInput, FormField, SelectInput, TextInput, feedback } from '@cluberp/ui';
import { api, apiBlob, ApiClientError } from '../api.js';
import { DocumentUploadPanel } from '../components/document-upload-panel.js';

type FamilyMember = {
  id: string;
  name: string;
  relationship: string;
  phone: string;
  email: string;
};

const FAMILY_RELATIONSHIPS = ['Father', 'Mother', 'Guardian', 'Spouse', 'Sibling', 'Emergency contact', 'Other'] as const;

function newFamilyMember(): FamilyMember {
  return {
    id: `fam-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: '',
    relationship: 'Guardian',
    phone: '',
    email: '',
  };
}

type SectionKey = 'basic' | 'documents' | 'family';

type PlayerDetail = {
  id: string;
  code: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string | null;
  positionId: string | null;
  squadId: string | null;
  jerseyNumber?: string | null;
  heightCm: number | null;
  weightKg: string | null;
  medicalNotes: string | null;
  guardianName: string | null;
  guardianPhone: string | null;
  guardianEmail: string | null;
  familyMembers?: FamilyMember[] | null;
  phone: string | null;
  email: string | null;
  photoData: string | null;
  hasPhoto?: boolean;
  documents?: PlayerDocument[];
  status: string;
};

type OptionItem = { id: string; name: string };

const DOCUMENT_CATEGORIES = [
  'ID / Passport',
  'Birth certificate',
  'Medical clearance',
  'Registration form',
  'Consent form',
  'Other',
];

function _formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function PlayerFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const photoInputRef = useRef<HTMLInputElement>(null);
  const _docInputRef = useRef<HTMLInputElement>(null);

  const [section, setSection] = useState<SectionKey>('basic');
  const [photoDirty, setPhotoDirty] = useState(false);
  const [documentsDirty, setDocumentsDirty] = useState(false);
  const [hydratedId, setHydratedId] = useState<string | null>(null);
  const [docCategory, _setDocCategory] = useState(DOCUMENT_CATEGORIES[0]!);
  const [_draggingDoc, _setDraggingDoc] = useState(false);

  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    dateOfBirth: '',
    positionId: '',
    squadId: '',
    jerseyNumber: '',
    heightCm: '',
    weightKg: '',
    phone: '',
    email: '',
    status: 'active',
    medicalNotes: '',
    guardianName: '',
    guardianPhone: '',
    guardianEmail: '',
    familyMembers: [] as FamilyMember[],
    photoData: null as string | null,
    documents: [] as PlayerDocument[],
  });

  const playerQuery = useQuery({
    queryKey: ['player', id],
    queryFn: () => api<PlayerDetail>(`/v1/players/${id}`),
    enabled: isEdit,
  });

  const squadsQuery = useQuery({
    queryKey: ['squads'],
    queryFn: () => api<{ items: OptionItem[] }>('/v1/squads'),
  });

  const positionsQuery = useQuery({
    queryKey: ['player-positions-options'],
    queryFn: () => api<ListResponse<OptionItem>>('/v1/player-positions?limit=100'),
  });

  useEffect(() => {
    const p = playerQuery.data;
    if (!p || hydratedId === p.id) return;
    setHydratedId(p.id);
    setForm({
      firstName: p.firstName ?? '',
      lastName: p.lastName ?? '',
      dateOfBirth: p.dateOfBirth ?? '',
      positionId: p.positionId ?? '',
      squadId: p.squadId ?? '',
      jerseyNumber: p.jerseyNumber ?? '',
      heightCm: p.heightCm ? String(p.heightCm) : '',
      weightKg: p.weightKg ? String(p.weightKg) : '',
      phone: p.phone ?? '',
      email: p.email ?? '',
      status: p.status ?? 'active',
      medicalNotes: p.medicalNotes ?? '',
      guardianName: p.guardianName ?? '',
      guardianPhone: p.guardianPhone ?? '',
      guardianEmail: p.guardianEmail ?? '',
      familyMembers:
        Array.isArray(p.familyMembers) && p.familyMembers.length > 0
          ? p.familyMembers
          : p.guardianName || p.guardianPhone || p.guardianEmail
            ? [
                {
                  id: 'fam-legacy-1',
                  name: p.guardianName ?? '',
                  relationship: 'Guardian',
                  phone: p.guardianPhone ?? '',
                  email: p.guardianEmail ?? '',
                },
              ]
            : [],
      photoData: p.photoData ?? null,
      documents: Array.isArray(p.documents) ? p.documents : [],
    });
    if (!p.photoData && p.id) {
      void apiBlob(`/v1/players/${p.id}/photo`)
        .then(
          (blob) =>
            new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result ?? ''));
              reader.onerror = () => reject(reader.error);
              reader.readAsDataURL(blob);
            }),
        )
        .then((photoData) => {
          if (photoData) setForm((current) => (current.photoData ? current : { ...current, photoData }));
        })
        .catch(() => undefined);
    }
  }, [playerQuery.data, hydratedId]);

  const save = useMutation({
    mutationFn: () =>
      api(isEdit ? `/v1/players/${id}` : '/v1/players', {
        method: isEdit ? 'PATCH' : 'POST',
        body: JSON.stringify({
          firstName: form.firstName,
          lastName: form.lastName,
          dateOfBirth: form.dateOfBirth || null,
          positionId: form.positionId || null,
          squadId: form.squadId || null,
          jerseyNumber: form.jerseyNumber || null,
          heightCm: form.heightCm ? Number(form.heightCm) : null,
          weightKg: form.weightKg ? Number(form.weightKg) : null,
          phone: form.phone || null,
          email: form.email || null,
          status: form.status,
          medicalNotes: form.medicalNotes || null,
          guardianName: form.familyMembers[0]?.name || form.guardianName || null,
          guardianPhone: form.familyMembers[0]?.phone || form.guardianPhone || null,
          guardianEmail: form.familyMembers[0]?.email || form.guardianEmail || null,
          familyMembers: form.familyMembers.filter((m) => m.name.trim() || m.phone.trim() || m.email.trim()),
          ...(photoDirty || !isEdit ? { photoData: form.photoData } : {}),
          ...(documentsDirty || !isEdit ? { documents: form.documents } : {}),
        }),
      }),
    onSuccess: () => {
      feedback.success(isEdit ? 'Player updated.' : 'Player created.');
      void queryClient.invalidateQueries({ queryKey: ['players'] });
      if (id) void queryClient.invalidateQueries({ queryKey: ['player', id] });
      navigate('/rugby/players');
    },
    onError: (err) => {
      feedback.error(err instanceof ApiClientError ? err.message : 'Could not save player.');
    },
  });

  const onPhotoSelected = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      feedback.error('Please select an image file.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      feedback.error('Photo must be smaller than 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPhotoDirty(true);
        setForm((current) => ({ ...current, photoData: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const _addDocuments = (files: FileList | File[]) => {
    const list = Array.from(files);
    for (const file of list) {
      if (file.size > 4 * 1024 * 1024) {
        feedback.error(`${file.name} is larger than 4 MB.`);
        continue;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result !== 'string') return;
        const doc: PlayerDocument = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          name: file.name,
          category: docCategory,
          mimeType: file.type || 'application/octet-stream',
          size: file.size,
          dataUrl: reader.result,
          uploadedAt: new Date().toISOString(),
        };
        setDocumentsDirty(true);
        setForm((current) => ({ ...current, documents: [...current.documents, doc] }));
      };
      reader.readAsDataURL(file);
    }
  };

  const navItems: { key: SectionKey; label: string; badge?: string }[] = [
    { key: 'basic', label: 'Basic details' },
    {
      key: 'documents',
      label: 'Documents',
      badge: form.documents.length ? String(form.documents.length) : undefined,
    },
    { key: 'family', label: 'Family details' },
  ];

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.firstName.trim() || !form.lastName.trim()) {
      setSection('basic');
      feedback.error('First name and last name are required.');
      return;
    }
    save.mutate();
  };

  return (
    <form onSubmit={handleSubmit} className="max-w-6xl space-y-5 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-line)] pb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/rugby/players')}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--color-line)] bg-white text-[var(--color-ink)] hover:bg-[var(--color-bg)]"
            aria-label="Back to players"
            title="Back to players"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4" aria-hidden>
              <path d="M19 12H5" />
              <path d="M12 19l-7-7 7-7" />
            </svg>
          </button>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-[var(--color-ink)]">
              {isEdit ? `Edit player${playerQuery.data?.code ? ` — ${playerQuery.data.code}` : ''}` : 'New player'}
            </h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="secondary" onClick={() => navigate('/rugby/players')}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Saving...' : isEdit ? 'Save changes' : 'Create player'}
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <aside className="w-full shrink-0 lg:w-60">
          <nav
            aria-label="Player form sections"
            className="flex flex-row gap-1 overflow-x-auto rounded-xl border border-[var(--color-line)] bg-white p-2 lg:flex-col"
          >
            {navItems.map((item) => {
              const active = section === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setSection(item.key)}
                  className={`flex min-w-[150px] items-center justify-between rounded-lg px-3 py-2.5 text-left transition-colors lg:min-w-0 ${
                    active
                      ? 'bg-[var(--color-ink)] text-white'
                      : 'text-[var(--color-ink)] hover:bg-[var(--color-bg)]'
                  }`}
                >
                  <div>
                    <p className="text-sm font-semibold leading-tight">{item.label}</p>
                  </div>
                  {item.badge ? (
                    <span
                      className={`ml-2 inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold ${
                        active ? 'bg-white/20 text-white' : 'bg-[var(--color-brand-tint)] text-[var(--color-ink)]'
                      }`}
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        </aside>

        <div className="min-w-0 flex-1 space-y-5">
          {section === 'basic' ? (
            <section className="rounded-xl border border-[var(--color-line)] bg-white p-6 space-y-6">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-base font-semibold text-[var(--color-ink)]">Basic details</h2>
                <button
                  type="button"
                  role="switch"
                  aria-checked={form.status === 'active'}
                  onClick={() => setForm({ ...form, status: form.status === 'active' ? 'inactive' : 'active' })}
                  className="inline-flex items-center gap-2.5 text-sm font-semibold text-[var(--color-ink)]"
                >
                  <span className={form.status === 'active' ? 'text-emerald-700' : 'text-[var(--color-muted)]'}>
                    {form.status === 'active' ? 'Active' : 'Inactive'}
                  </span>
                  <span
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                      form.status === 'active' ? 'bg-emerald-500' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                        form.status === 'active' ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-4 border-b border-[var(--color-line)] pb-5">
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={onPhotoSelected}
                />
                <button
                  type="button"
                  onClick={() => photoInputRef.current?.click()}
                  className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-dashed border-[var(--color-line)] bg-[var(--color-bg)] text-xs font-medium text-[var(--color-muted)] hover:border-[var(--color-ink)]"
                >
                  {form.photoData ? (
                    <img src={form.photoData} alt="Player photo" className="h-full w-full object-cover" />
                  ) : (
                    'Photo'
                  )}
                </button>
                <div className="space-y-1">
                  <p className="text-sm font-medium text-[var(--color-ink)]">Player photo</p>
                  <p className="text-xs text-[var(--color-muted)]">PNG or JPG up to 2 MB.</p>
                  <div className="flex gap-2 pt-1">
                    <Button type="button" variant="secondary" onClick={() => photoInputRef.current?.click()}>
                      {form.photoData ? 'Change photo' : 'Upload photo'}
                    </Button>
                    {form.photoData ? (
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => {
                          setPhotoDirty(true);
                          setForm((current) => ({ ...current, photoData: null }));
                        }}
                      >
                        Remove
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="First name" htmlFor="p-first" required>
                  <TextInput
                    id="p-first"
                    value={form.firstName}
                    onChange={(e) => setForm({ ...form, firstName: e.target.value })}
                  />
                </FormField>
                <FormField label="Last name" htmlFor="p-last" required>
                  <TextInput
                    id="p-last"
                    value={form.lastName}
                    onChange={(e) => setForm({ ...form, lastName: e.target.value })}
                  />
                </FormField>
                <FormField label="Date of birth" htmlFor="p-dob">
                  <DateInput
                    id="p-dob"
                    value={form.dateOfBirth}
                    onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                  />
                </FormField>
                <FormField label="Jersey number" htmlFor="p-jersey">
                  <TextInput
                    id="p-jersey"
                    value={form.jerseyNumber}
                    onChange={(e) => setForm({ ...form, jerseyNumber: e.target.value })}
                  />
                </FormField>
                <FormField label="Squad" htmlFor="p-squad">
                  <SelectInput
                    id="p-squad"
                    value={form.squadId}
                    onChange={(e) => setForm({ ...form, squadId: e.target.value })}
                  >
                    <option value="">Unassigned</option>
                    {(squadsQuery.data?.items ?? []).map((squad) => (
                      <option key={squad.id} value={squad.id}>
                        {squad.name}
                      </option>
                    ))}
                  </SelectInput>
                </FormField>
                <FormField label="Position" htmlFor="p-position">
                  <SelectInput
                    id="p-position"
                    value={form.positionId}
                    onChange={(e) => setForm({ ...form, positionId: e.target.value })}
                  >
                    <option value="">Unassigned</option>
                    {(positionsQuery.data?.items ?? []).map((pos) => (
                      <option key={pos.id} value={pos.id}>
                        {pos.name}
                      </option>
                    ))}
                  </SelectInput>
                </FormField>
                <FormField label="Height (cm)" htmlFor="p-height">
                  <TextInput
                    id="p-height"
                    type="number"
                    placeholder="178"
                    value={form.heightCm}
                    onChange={(e) => setForm({ ...form, heightCm: e.target.value })}
                  />
                </FormField>
                <FormField label="Weight (kg)" htmlFor="p-weight">
                  <TextInput
                    id="p-weight"
                    type="number"
                    step="0.1"
                    placeholder="82.5"
                    value={form.weightKg}
                    onChange={(e) => setForm({ ...form, weightKg: e.target.value })}
                  />
                </FormField>
                <FormField label="Phone" htmlFor="p-phone">
                  <TextInput
                    id="p-phone"
                    placeholder="+94 77 123 4567"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  />
                </FormField>
                <FormField label="Email" htmlFor="p-email">
                  <TextInput
                    id="p-email"
                    type="email"
                    placeholder="player@club.org"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                  />
                </FormField>
                <div className="sm:col-span-2">
                  <FormField label="Medical notes" htmlFor="p-medical">
                    <TextInput
                      id="p-medical"
                      placeholder="Allergies, conditions, or clearance notes"
                      value={form.medicalNotes}
                      onChange={(e) => setForm({ ...form, medicalNotes: e.target.value })}
                    />
                  </FormField>
                </div>
              </div>

              <div className="flex justify-end border-t border-[var(--color-line)] pt-4">
                <Button type="button" variant="secondary" onClick={() => setSection('documents')}>
                  Next: Documents
                </Button>
              </div>
            </section>
          ) : null}

          {section === 'documents' ? (
            <section className="rounded-xl border border-[var(--color-line)] bg-white p-6 space-y-5">
              <div>
                <h2 className="text-base font-semibold text-[var(--color-ink)]">Documents</h2>
              </div>

              <DocumentUploadPanel
                documents={form.documents}
                onAdd={(added) => {
                  setDocumentsDirty(true);
                  setForm((current) => ({ ...current, documents: [...current.documents, ...added] }));
                }}
                onRemove={(id) => {
                  setDocumentsDirty(true);
                  setForm((current) => ({
                    ...current,
                    documents: current.documents.filter((item) => item.id !== id),
                  }));
                }}
              />

              <div className="flex justify-between border-t border-[var(--color-line)] pt-4">
                <Button type="button" variant="secondary" onClick={() => setSection('basic')}>
                  Back: Basic details
                </Button>
                <Button type="button" variant="secondary" onClick={() => setSection('family')}>
                  Next: Family details
                </Button>
              </div>
            </section>
          ) : null}

          {section === 'family' ? (
            <section className="rounded-xl border border-[var(--color-line)] bg-white p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-semibold text-[var(--color-ink)]">Family details</h2>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() =>
                    setForm((current) => ({
                      ...current,
                      familyMembers: [...current.familyMembers, newFamilyMember()],
                    }))
                  }
                >
                  + Add family member
                </Button>
              </div>

              {form.familyMembers.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--color-line)] bg-[var(--color-bg)] px-4 py-6 text-center text-xs text-[var(--color-muted)]">
                  No family members added yet. Click &ldquo;+ Add family member&rdquo; to add parent, guardian, or emergency contact details.
                </div>
              ) : (
                <div className="space-y-4">
                  {form.familyMembers.map((member, index) => (
                    <div
                      key={member.id}
                      className="rounded-xl border border-[var(--color-line)] bg-[var(--color-bg)]/40 p-4 space-y-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold uppercase tracking-wider text-[var(--color-muted)]">
                          Family member {index + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setForm((current) => ({
                              ...current,
                              familyMembers: current.familyMembers.filter((item) => item.id !== member.id),
                            }))
                          }
                          className="text-xs font-semibold text-[var(--color-danger,#dc2626)] hover:underline"
                        >
                          Remove
                        </button>
                      </div>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <FormField label="Full name" htmlFor={`fam-name-${member.id}`}>
                          <TextInput
                            id={`fam-name-${member.id}`}
                            placeholder="e.g. Sunil Perera"
                            value={member.name}
                            onChange={(e) =>
                              setForm((current) => ({
                                ...current,
                                familyMembers: current.familyMembers.map((item) =>
                                  item.id === member.id ? { ...item, name: e.target.value } : item,
                                ),
                              }))
                            }
                          />
                        </FormField>
                        <FormField label="Relationship" htmlFor={`fam-rel-${member.id}`}>
                          <SelectInput
                            id={`fam-rel-${member.id}`}
                            value={member.relationship}
                            onChange={(e) =>
                              setForm((current) => ({
                                ...current,
                                familyMembers: current.familyMembers.map((item) =>
                                  item.id === member.id ? { ...item, relationship: e.target.value } : item,
                                ),
                              }))
                            }
                          >
                            {FAMILY_RELATIONSHIPS.map((rel) => (
                              <option key={rel} value={rel}>
                                {rel}
                              </option>
                            ))}
                          </SelectInput>
                        </FormField>
                        <FormField label="Phone" htmlFor={`fam-phone-${member.id}`}>
                          <TextInput
                            id={`fam-phone-${member.id}`}
                            placeholder="+94 77 123 4567"
                            value={member.phone}
                            onChange={(e) =>
                              setForm((current) => ({
                                ...current,
                                familyMembers: current.familyMembers.map((item) =>
                                  item.id === member.id ? { ...item, phone: e.target.value } : item,
                                ),
                              }))
                            }
                          />
                        </FormField>
                        <FormField label="Email" htmlFor={`fam-email-${member.id}`}>
                          <TextInput
                            id={`fam-email-${member.id}`}
                            type="email"
                            placeholder="parent@example.com"
                            value={member.email}
                            onChange={(e) =>
                              setForm((current) => ({
                                ...current,
                                familyMembers: current.familyMembers.map((item) =>
                                  item.id === member.id ? { ...item, email: e.target.value } : item,
                                ),
                              }))
                            }
                          />
                        </FormField>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-between border-t border-[var(--color-line)] pt-4">
                <Button type="button" variant="secondary" onClick={() => setSection('documents')}>
                  Back: Documents
                </Button>
                <Button type="submit" disabled={save.isPending}>
                  {save.isPending ? 'Saving...' : isEdit ? 'Save changes' : 'Create player'}
                </Button>
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </form>
  );
}
