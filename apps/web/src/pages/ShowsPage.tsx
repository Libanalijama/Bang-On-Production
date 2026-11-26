import React, { useEffect, useState } from 'react';
import { Layers, Palette, Plus, Save, SlidersHorizontal, Trash2, Tv, Upload, X } from 'lucide-react';
import { Select } from '../components/Select';
import { api } from '../lib/api';
import { playTone } from '../lib/sound';
import { hasRole, type AuthUser, type RouteState } from '../lib/types';

interface ShowItem {
  id: string;
  parent_show_id: string | null;
  show_type: 'parent_brand' | 'edition' | 'show';
  title: string;
  short_name: string;
  format: string;
  description: string;
  logo_path: string | null;
  brand_color: string;
  target_runtime_mins: number;
  clipping_strategy: {
    defaultFraming?: string;
    promptHint?: string;
  };
  seasons: Array<{ id: string; season_number: number; title: string; episodeCount: number; publishedCount: number; completionPct: number }>;
  episodeCount: number;
  completionPct: number;
}

interface Props {
  user: AuthUser;
  onNavigate: (next: RouteState) => void;
}

const COLOR_SWATCHES = ['#38BDF8', '#10B981', '#F59E0B', '#EF4444', '#EC4899', '#8B5CF6', '#3B82F6', '#14B8A6'];

export function ShowsPage({ user, onNavigate }: Props) {
  const [shows, setShows] = useState<ShowItem[]>([]);
  const [editingShow, setEditingShow] = useState<ShowItem | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [createLogoFile, setCreateLogoFile] = useState<File | null>(null);
  const [createLogoPreview, setCreateLogoPreview] = useState<string | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  const [form, setForm] = useState({
    title: '',
    short_name: '',
    show_type: 'show' as 'show' | 'edition' | 'parent_brand',
    parent_show_id: '',
    format: '',
    brand_color: '#38BDF8',
    defaultFraming: 'auto',
  });
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const canManage = hasRole(user, ['admin', 'producer']);

  async function load() {
    const res = await api<{ shows: ShowItem[] }>('/api/shows');
    setShows(res.shows);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setErr('');
    try {
      const created = await api<{ id: string }>('/api/shows', {
        method: 'POST',
        body: {
          title: form.title.trim(),
          short_name: form.short_name.trim().toUpperCase(),
          show_type: form.show_type,
          parent_show_id: form.show_type === 'edition' ? form.parent_show_id || null : null,
          format: form.format.trim(),
          brand_color: form.brand_color,
          clipping_strategy: {
            defaultFraming: form.defaultFraming,
          },
        },
      });
      if (createLogoFile && created.id) {
        const fd = new FormData();
        fd.append('file', createLogoFile);
        await api(`/api/shows/${created.id}/logo`, { method: 'POST', body: fd, isFormData: true });
      }
      playTone('success');
      setShowCreate(false);
      setCreateLogoFile(null);
      setCreateLogoPreview(null);
      setForm({ title: '', short_name: '', show_type: 'show', parent_show_id: '', format: '', brand_color: '#38BDF8', defaultFraming: 'auto' });
      setMsg(`Created "${form.title.trim()}"`);
      load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Could not create show');
    }
  }

  async function handleSaveCustomizations(e: React.FormEvent) {
    e.preventDefault();
    if (!editingShow) return;
    setErr('');
    try {
      await api(`/api/shows/${editingShow.id}`, {
        method: 'PATCH',
        body: {
          title: editingShow.title.trim(),
          short_name: editingShow.short_name.trim().toUpperCase(),
          format: editingShow.format,
          description: editingShow.description,
          brand_color: editingShow.brand_color,
          logo_path: editingShow.logo_path,
          clipping_strategy: editingShow.clipping_strategy,
        },
      });
      playTone('success');
      setMsg(`Saved changes to ${editingShow.title}`);
      setEditingShow(null);
      load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Could not save changes');
    }
  }

  async function handleEditLogoUpload(file: File) {
    if (!editingShow) return;
    setUploadingLogo(true);
    setErr('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api<{ logo_path: string }>(`/api/shows/${editingShow.id}/logo`, {
        method: 'POST',
        body: fd,
        isFormData: true,
      });
      setEditingShow({ ...editingShow, logo_path: res.logo_path });
      playTone('success');
      load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Logo upload failed');
    } finally {
      setUploadingLogo(false);
    }
  }

  async function handleDeleteShow() {
    if (!editingShow) return;
    if (!window.confirm(`Delete "${editingShow.title}"? Original NAS files are never deleted.`)) return;
    setErr('');
    try {
      await api(`/api/shows/${editingShow.id}`, { method: 'DELETE' });
      playTone('tick');
      setMsg(`Deleted "${editingShow.title}"`);
      setEditingShow(null);
      load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Could not delete show');
    }
  }

  const parentBrands = shows.filter((s) => s.show_type === 'parent_brand');
  const standaloneShows = shows.filter((s) => s.show_type === 'show');
  const editionsFor = (parentId: string) => shows.filter((s) => s.parent_show_id === parentId);

  return (
    <div className="space-y-6 max-w-[1440px] mx-auto page-enter">
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-medium text-[#EDEDED] tracking-[-0.02em]">Shows</h1>
          <p className="text-[13px] text-[#A1A1A6] mt-1">Manage your Bang On shows, editions, custom logos, and episodes</p>
        </div>
        {canManage && (
          <button
            onClick={() => setShowCreate(true)}
            className="h-9 px-4 rounded-lg btn-primary text-[13px] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" strokeWidth={1.5} /> New show
          </button>
        )}
      </div>

      {msg && (
        <div className="px-4 py-2.5 rounded-lg bg-[#4CC38A]/10 border border-[#4CC38A]/25 text-[12px] text-[#EDEDED] flex items-center justify-between gap-3">
          <span>{msg}</span>
          <button onClick={() => setMsg('')} className="text-[#85858B] hover:text-[#EDEDED] cursor-pointer p-0.5"><X className="w-3.5 h-3.5" strokeWidth={1.5} /></button>
        </div>
      )}
      {err && (
        <div className="px-4 py-2.5 rounded-lg bg-[#E5484D]/10 border border-[#E5484D]/25 text-[12px] text-[#E5484D] flex items-center justify-between gap-3">
          <span>{err}</span>
          <button onClick={() => setErr('')} className="text-[#E5484D]/80 hover:text-[#E5484D] cursor-pointer p-0.5"><X className="w-3.5 h-3.5" strokeWidth={1.5} /></button>
        </div>
      )}

      {/* Parent Brands with Nested Editions */}
      {parentBrands.map((brand) => (
        <div key={brand.id} className="hud-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.08)] flex items-center justify-center shrink-0">
                <Layers className="w-4 h-4 text-[#85858B]" strokeWidth={1.5} />
              </div>
              <div>
                <div className="flex items-center gap-2 text-[11px] text-[#85858B]">
                  <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: brand.brand_color }} />
                  Parent brand
                </div>
                <h2 className="text-[17px] font-medium text-[#EDEDED] tracking-[-0.01em]">{brand.title}</h2>
                {brand.description && <p className="text-[12px] text-[#85858B]">{brand.description}</p>}
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-md bg-[#232325] border border-[rgba(237,237,237,0.08)] text-[12px] font-mono-tc text-[#A1A1A6]">
              {editionsFor(brand.id).length} editions
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {editionsFor(brand.id).map((ed) => (
              <ShowCard
                key={ed.id}
                show={ed}
                canManage={canManage}
                onCustomize={() => setEditingShow(ed)}
                onOpenEpisodes={() => onNavigate({ page: 'episodes', showId: ed.id })}
              />
            ))}
          </div>
        </div>
      ))}

      {/* Standalone Shows */}
      <div>
        <h2 className="text-[14px] font-medium text-[#A1A1A6] mb-3 flex items-center gap-2">
          <Tv className="w-4 h-4 text-[#85858B]" strokeWidth={1.5} /> Standalone shows
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {standaloneShows.map((s) => (
            <ShowCard
              key={s.id}
              show={s}
              canManage={canManage}
              onCustomize={() => setEditingShow(s)}
              onOpenEpisodes={() => onNavigate({ page: 'episodes', showId: s.id })}
            />
          ))}
        </div>
      </div>

      {/* Create New Show Modal */}
      {showCreate && canManage && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <form onSubmit={handleCreate} className="w-full max-w-lg rounded-xl bg-[#19191B] border border-[rgba(237,237,237,0.12)] p-6 space-y-4 dropdown-pop text-[12px]">
            <div className="flex items-center justify-between">
              <h2 className="text-[17px] font-medium text-[#EDEDED]">Create new show</h2>
              <button type="button" onClick={() => setShowCreate(false)} className="p-1 text-[#85858B] hover:text-[#EDEDED] cursor-pointer">
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="block text-[#A1A1A6] mb-1.5">Show name</label>
                <input
                  required
                  placeholder="e.g. AskLibz Show"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[13px] text-[#EDEDED] placeholder:text-[#606066] focus:outline-none focus:border-[rgba(237,237,237,0.28)]"
                />
              </div>
              <div>
                <label className="block text-[#A1A1A6] mb-1.5">Short code</label>
                <input
                  required
                  maxLength={12}
                  placeholder="e.g. ASK"
                  value={form.short_name}
                  onChange={(e) => setForm({ ...form, short_name: e.target.value.toUpperCase() })}
                  className="w-full h-9 px-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[13px] text-[#EDEDED] font-mono-tc placeholder:text-[#606066] focus:outline-none focus:border-[rgba(237,237,237,0.28)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[#A1A1A6] mb-1.5">Show type</label>
                <Select
                  value={form.show_type}
                  onChange={(val) => setForm({ ...form, show_type: val as 'show' | 'edition' | 'parent_brand' })}
                  className="w-full"
                  options={[
                    { value: 'show', label: 'Standalone show' },
                    { value: 'edition', label: 'Edition of parent brand' },
                    { value: 'parent_brand', label: 'Parent brand' },
                  ]}
                />
              </div>
              {form.show_type === 'edition' ? (
                <div>
                  <label className="block text-[#A1A1A6] mb-1.5">Parent brand</label>
                  <Select
                    value={form.parent_show_id}
                    onChange={(val) => setForm({ ...form, parent_show_id: val })}
                    className="w-full"
                    placeholder="Select parent..."
                    options={parentBrands.map((p) => ({ value: p.id, label: p.title }))}
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-[#A1A1A6] mb-1.5">Default clip framing</label>
                  <Select
                    value={form.defaultFraming}
                    onChange={(val) => setForm({ ...form, defaultFraming: val })}
                    className="w-full"
                    options={[
                      { value: 'auto', label: 'Auto face track (recommended)' },
                      { value: 'active_speaker', label: 'Single speaker 9:16' },
                      { value: 'split_2up', label: '2-presenter split' },
                      { value: 'panel_safe', label: 'Group panel safe' },
                    ]}
                  />
                </div>
              )}
            </div>

            <div>
              <label className="block text-[#A1A1A6] mb-1.5">Format / description</label>
              <input
                placeholder="e.g. Solo exploration & unfiltered commentary"
                value={form.format}
                onChange={(e) => setForm({ ...form, format: e.target.value })}
                className="w-full h-9 px-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[13px] text-[#EDEDED] placeholder:text-[#606066] focus:outline-none focus:border-[rgba(237,237,237,0.28)]"
              />
            </div>

            {/* Logo Upload on Creation */}
            <div>
              <label className="block text-[#A1A1A6] mb-1.5">Show logo <span className="text-[#606066]">(optional)</span></label>
              <div className="flex items-center gap-3">
                {createLogoPreview && (
                  <img src={createLogoPreview} alt="Logo preview" className="h-11 w-16 object-contain rounded-lg bg-[#0F0F10] p-1 border border-[rgba(237,237,237,0.08)]" />
                )}
                <label className="h-9 px-3.5 rounded-lg btn-secondary inline-flex items-center gap-1.5 cursor-pointer text-[12px]">
                  <Upload className="w-3.5 h-3.5 text-[#85858B]" strokeWidth={1.5} />
                  {createLogoFile ? createLogoFile.name : 'Upload PNG / JPG logo'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      setCreateLogoFile(f);
                      setCreateLogoPreview(f ? URL.createObjectURL(f) : null);
                    }}
                  />
                </label>
              </div>
            </div>

            {/* Brand Color Swatches */}
            <div>
              <label className="block text-[#A1A1A6] mb-1.5 flex items-center gap-1.5">
                <Palette className="w-3.5 h-3.5 text-[#85858B]" strokeWidth={1.5} /> Brand color
              </label>
              <div className="flex items-center gap-2">
                {COLOR_SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setForm({ ...form, brand_color: c })}
                    className={`w-6 h-6 rounded-full border-2 cursor-pointer transition-transform ${
                      form.brand_color === c ? 'border-[#EDEDED] scale-110' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
                <input
                  type="color"
                  value={form.brand_color}
                  onChange={(e) => setForm({ ...form, brand_color: e.target.value })}
                  className="h-7 w-9 rounded bg-transparent cursor-pointer ml-1"
                  title="Custom color"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreate(false)} className="h-9 px-4 rounded-lg btn-secondary text-[13px] cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="h-9 px-4 rounded-lg btn-primary text-[13px] cursor-pointer">
                Create show
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Customize Show Modal */}
      {editingShow && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveCustomizations}
            className="w-full max-w-lg rounded-xl bg-[#19191B] border border-[rgba(237,237,237,0.12)] p-6 space-y-4 dropdown-pop text-[12px]"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: editingShow.brand_color }} />
                <h3 className="text-[17px] font-medium text-[#EDEDED]">Customize show</h3>
              </div>
              <button type="button" onClick={() => setEditingShow(null)} className="p-1 text-[#85858B] hover:text-[#EDEDED] cursor-pointer">
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>

            {/* Logo Uploader */}
            <div className="p-3.5 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.08)] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="h-12 w-20 rounded-lg bg-[#0F0F10] border border-[rgba(237,237,237,0.08)] flex items-center justify-center p-1.5 overflow-hidden">
                  {editingShow.logo_path ? (
                    <img src={editingShow.logo_path} alt={editingShow.title} className="max-h-full max-w-full object-contain" />
                  ) : (
                    <span className="text-[10px] text-[#606066]">No logo</span>
                  )}
                </div>
                <div>
                  <div className="font-medium text-[#EDEDED]">Show logo</div>
                  <div className="text-[11px] text-[#85858B]">PNG, JPG, WebP or SVG</div>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <label className="h-8 px-3 rounded-lg btn-secondary cursor-pointer inline-flex items-center gap-1.5 text-[12px]">
                  <Upload className="w-3.5 h-3.5 text-[#85858B]" strokeWidth={1.5} /> {uploadingLogo ? 'Uploading...' : 'Upload'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={uploadingLogo}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleEditLogoUpload(f);
                      e.target.value = '';
                    }}
                  />
                </label>
                {editingShow.logo_path && (
                  <button
                    type="button"
                    onClick={() => setEditingShow({ ...editingShow, logo_path: null })}
                    className="h-8 w-8 rounded-lg btn-secondary inline-flex items-center justify-center text-[#85858B] hover:text-[#E5484D] cursor-pointer"
                    title="Remove logo"
                  >
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="block text-[#A1A1A6] mb-1.5">Show name</label>
                <input
                  required
                  value={editingShow.title}
                  onChange={(e) => setEditingShow({ ...editingShow, title: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[13px] text-[#EDEDED] focus:outline-none focus:border-[rgba(237,237,237,0.28)]"
                />
              </div>
              <div>
                <label className="block text-[#A1A1A6] mb-1.5">Short code</label>
                <input
                  required
                  maxLength={12}
                  value={editingShow.short_name}
                  onChange={(e) => setEditingShow({ ...editingShow, short_name: e.target.value.toUpperCase() })}
                  className="w-full h-9 px-3 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[13px] text-[#EDEDED] font-mono-tc focus:outline-none focus:border-[rgba(237,237,237,0.28)]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[#A1A1A6] mb-1.5">Format / description</label>
              <textarea
                rows={2}
                value={editingShow.format || editingShow.description || ''}
                onChange={(e) => setEditingShow({ ...editingShow, format: e.target.value, description: e.target.value })}
                className="w-full px-3 py-2 rounded-lg bg-[#141415] border border-[rgba(237,237,237,0.10)] text-[13px] text-[#EDEDED] focus:outline-none focus:border-[rgba(237,237,237,0.28)]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[#A1A1A6] mb-1.5">Brand color</label>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {COLOR_SWATCHES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setEditingShow({ ...editingShow, brand_color: c })}
                      className={`w-5 h-5 rounded-full border-2 cursor-pointer ${
                        editingShow.brand_color === c ? 'border-[#EDEDED] scale-110' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                  <input
                    type="color"
                    value={editingShow.brand_color}
                    onChange={(e) => setEditingShow({ ...editingShow, brand_color: e.target.value })}
                    className="h-6 w-8 bg-transparent cursor-pointer"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[#A1A1A6] mb-1.5">Default clip framing</label>
                <Select
                  value={editingShow.clipping_strategy.defaultFraming || 'auto'}
                  onChange={(val) =>
                    setEditingShow({
                      ...editingShow,
                      clipping_strategy: { ...editingShow.clipping_strategy, defaultFraming: val },
                    })
                  }
                  className="w-full"
                  options={[
                    { value: 'auto', label: 'Auto face track' },
                    { value: 'active_speaker', label: 'Single speaker 9:16' },
                    { value: 'split_2up', label: '2-presenter split' },
                    { value: 'panel_safe', label: 'Group panel safe' },
                  ]}
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-[rgba(237,237,237,0.08)]">
              <button
                type="button"
                onClick={handleDeleteShow}
                className="h-8 px-3 rounded-lg btn-secondary text-[#E5484D] hover:bg-[#E5484D]/12 text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} /> Delete show
              </button>
              <div className="flex gap-2">
                <button type="button" onClick={() => setEditingShow(null)} className="h-9 px-3.5 rounded-lg btn-secondary text-[13px] cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="h-9 px-4 rounded-lg btn-primary text-[13px] inline-flex items-center gap-1.5 cursor-pointer">
                  <Save className="w-3.5 h-3.5" strokeWidth={1.5} /> Save changes
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function ShowCard({
  show,
  canManage,
  onCustomize,
  onOpenEpisodes,
}: {
  show: ShowItem;
  canManage: boolean;
  onCustomize: () => void;
  onOpenEpisodes: () => void;
}) {
  return (
    <div className="rounded-xl bg-[#141415] border border-[rgba(237,237,237,0.08)] hover:border-[rgba(237,237,237,0.14)] p-4 flex flex-col justify-between gap-4 transition-colors">
      <div>
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            {show.logo_path && (
              <div className="h-10 w-14 rounded-lg bg-[#0F0F10] border border-[rgba(237,237,237,0.06)] p-1.5 flex items-center justify-center shrink-0">
                <img src={show.logo_path} alt={show.title} className="max-h-full max-w-full object-contain" />
              </div>
            )}
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-mono-tc font-medium text-[#A1A1A6]">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: show.brand_color }} />
                {show.short_name}
              </span>
              <h3 className="font-medium text-[15px] text-[#EDEDED] mt-0.5 truncate">{show.title}</h3>
            </div>
          </div>
          <span className="font-mono-tc text-[13px] font-medium text-[#EDEDED] shrink-0">
            {show.completionPct}%
          </span>
        </div>

        {(show.format || show.description) && (
          <p className="text-[12px] text-[#85858B] mt-2.5 line-clamp-2">{show.format || show.description}</p>
        )}

        {/* Season Progress Bars */}
        <div className="mt-3.5 space-y-2">
          {show.seasons.map((sea) => (
            <div key={sea.id} className="text-[11px]">
              <div className="flex justify-between text-[#85858B] mb-1">
                <span>{sea.title}</span>
                <span className="font-mono-tc text-[#A1A1A6]">
                  {sea.episodeCount} {sea.episodeCount === 1 ? 'episode' : 'episodes'} · {sea.completionPct}%
                </span>
              </div>
              <div className="h-1 rounded-full bg-[#232325] overflow-hidden">
                <div
                  className="h-full rounded-full transition-[width] duration-300"
                  style={{ width: `${sea.completionPct}%`, backgroundColor: show.brand_color }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-2 pt-1">
        <button
          onClick={onOpenEpisodes}
          className="flex-1 h-8 rounded-lg btn-secondary text-[12px] cursor-pointer"
        >
          View episodes
        </button>
        {canManage && (
          <button
            onClick={onCustomize}
            className="h-8 px-3 rounded-lg bg-[#19191B] hover:bg-[#232325] border border-[rgba(237,237,237,0.08)] text-[12px] text-[#A1A1A6] hover:text-[#EDEDED] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#85858B]" strokeWidth={1.5} /> Customize
          </button>
        )}
      </div>
    </div>
  );
}
