import React, { useEffect, useState } from 'react';
import { Layers, Plus, Save, Scissors, Tv, X } from 'lucide-react';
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
  deliverable_template: Record<string, number>;
  clipping_strategy: {
    defaultFraming?: string;
    targetCount?: number;
    minDurationSec?: number;
    maxDurationSec?: number;
    speakerCount?: number;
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

export function ShowsPage({ user, onNavigate }: Props) {
  const [shows, setShows] = useState<ShowItem[]>([]);
  const [editingShow, setEditingShow] = useState<ShowItem | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    title: '',
    short_name: '',
    show_type: 'show' as 'show' | 'edition' | 'parent_brand',
    parent_show_id: '',
    format: '',
    brand_color: '#38BDF8',
    target_runtime_mins: 60,
    short_clip: 6,
    trailer: 1,
    thumbnail: 2,
    defaultFraming: 'active_speaker',
  });
  const [msg, setMsg] = useState('');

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
    await api('/api/shows', {
      method: 'POST',
      body: {
        title: form.title,
        short_name: form.short_name,
        show_type: form.show_type,
        parent_show_id: form.show_type === 'edition' ? form.parent_show_id || null : null,
        format: form.format,
        brand_color: form.brand_color,
        target_runtime_mins: Number(form.target_runtime_mins),
        deliverable_template: {
          long_form: 1,
          trailer: Number(form.trailer),
          short_clip: Number(form.short_clip),
          thumbnail: Number(form.thumbnail),
          promo: 0,
        },
        clipping_strategy: {
          defaultFraming: form.defaultFraming,
          targetCount: Number(form.short_clip),
          minDurationSec: 20,
          maxDurationSec: 60,
        },
      },
    });
    playTone('success');
    setShowCreate(false);
    setForm({ ...form, title: '', short_name: '', format: '' });
    load();
  }

  async function handleSaveTemplate() {
    if (!editingShow) return;
    await api(`/api/shows/${editingShow.id}`, {
      method: 'PATCH',
      body: {
        brand_color: editingShow.brand_color,
        deliverable_template: editingShow.deliverable_template,
        clipping_strategy: editingShow.clipping_strategy,
      },
    });
    playTone('success');
    setMsg(`Saved template for ${editingShow.title}`);
    setEditingShow(null);
    load();
  }

  const parentBrands = shows.filter((s) => s.show_type === 'parent_brand');
  const standaloneShows = shows.filter((s) => s.show_type === 'show');
  const editionsFor = (parentId: string) => shows.filter((s) => s.parent_show_id === parentId);

  return (
    <div className="space-y-5 max-w-[1500px] mx-auto">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-[10px] font-display uppercase tracking-widest text-sky-400 font-bold">
            Bang On Entertainment Catalogue
          </div>
          <h1 className="font-display text-2xl font-bold text-white">Shows, Editions & Deliverable Templates</h1>
        </div>
        {canManage && (
          <button
            onClick={() => setShowCreate((v) => !v)}
            className="px-3.5 py-2 rounded-lg bg-sky-400 hover:bg-sky-300 text-[#070A12] font-display font-bold text-xs uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> New Show / Edition
          </button>
        )}
      </div>

      {msg && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-200 flex items-center justify-between gap-3">
          <span>{msg}</span>
          <button onClick={() => setMsg('')} className="text-emerald-300/80 hover:text-white cursor-pointer p-0.5"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {showCreate && canManage && (
        <form onSubmit={handleCreate} className="hud-card p-4 grid grid-cols-1 md:grid-cols-4 gap-3 border-t-2 border-t-sky-400">
          <input
            required
            placeholder="Show Title"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            className="px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10 text-xs focus:outline-none focus:border-sky-400/60"
          />
          <input
            required
            placeholder="Short Code (e.g. TGIQ)"
            value={form.short_name}
            onChange={(e) => setForm({ ...form, short_name: e.target.value.toUpperCase() })}
            className="px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10 text-xs focus:outline-none focus:border-sky-400/60"
          />
          <Select
            value={form.show_type}
            onChange={(val) => setForm({ ...form, show_type: val as 'show' | 'edition' | 'parent_brand' })}
            options={[
              { value: 'show', label: 'Standalone Show' },
              { value: 'edition', label: 'Edition of Parent Brand' },
              { value: 'parent_brand', label: 'Parent Brand' },
            ]}
          />
          {form.show_type === 'edition' ? (
            <Select
              value={form.parent_show_id}
              onChange={(val) => setForm({ ...form, parent_show_id: val })}
              placeholder="Select Parent Brand..."
              options={parentBrands.map((p) => ({ value: p.id, label: p.title }))}
            />
          ) : (
            <input
              placeholder="Format (e.g. 2-presenter discussion)"
              value={form.format}
              onChange={(e) => setForm({ ...form, format: e.target.value })}
              className="px-3 py-2 rounded-lg bg-[#0B111E] border border-white/10 text-xs focus:outline-none focus:border-sky-400/60"
            />
          )}
          <div className="flex items-center gap-2 text-xs">
            <label className="text-slate-400">Color</label>
            <input type="color" value={form.brand_color} onChange={(e) => setForm({ ...form, brand_color: e.target.value })} className="h-8 w-12 bg-transparent cursor-pointer" />
            <label className="text-slate-400 ml-2">Clips/Ep</label>
            <input type="number" min={0} max={30} value={form.short_clip} onChange={(e) => setForm({ ...form, short_clip: Number(e.target.value) })} className="w-16 px-2 py-1.5 rounded-lg bg-[#0B111E] border border-white/10" />
          </div>
          <Select
            value={form.defaultFraming}
            onChange={(val) => setForm({ ...form, defaultFraming: val })}
            options={[
              { value: 'active_speaker', label: 'Framing: Active Speaker' },
              { value: 'split_2up', label: 'Framing: 2-Presenter Split' },
              { value: 'panel_safe', label: 'Framing: 7-Person Panel Safe' },
            ]}
          />
          <div className="md:col-span-2 flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="px-3 py-2 rounded-lg bg-white/[0.06] hover:bg-white/10 text-xs text-slate-300 cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-[#070A12] font-semibold text-xs cursor-pointer">
              Create Show
            </button>
          </div>
        </form>
      )}

      {/* Parent Brands with Nested Editions (Correct Me If I'm Wrong -> Sports / Internet / Music) */}
      {parentBrands.map((brand) => (
        <div key={brand.id} className="hud-card p-5 border-t-2" style={{ borderTopColor: brand.brand_color }}>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-[#070A12] border border-slate-800">
                <Layers className="w-5 h-5 text-sky-400" />
              </div>
              <div>
                <div className="text-[10px] font-display uppercase tracking-widest text-sky-400">Parent Brand</div>
                <h2 className="font-display text-lg font-bold text-white">{brand.title}</h2>
                <p className="text-xs text-slate-400">{brand.description}</p>
              </div>
            </div>
            <span className="px-2.5 py-1 rounded bg-slate-800 text-xs font-mono-tc text-slate-300">
              {editionsFor(brand.id).length} Editions
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {editionsFor(brand.id).map((ed) => (
              <ShowCard key={ed.id} show={ed} canManage={canManage} onEdit={() => setEditingShow(ed)} onOpenEpisodes={() => onNavigate({ page: 'episodes' })} />
            ))}
          </div>
        </div>
      ))}

      {/* Standalone Shows */}
      <div>
        <h2 className="font-display text-sm font-bold uppercase tracking-wider text-slate-300 mb-3 flex items-center gap-2">
          <Tv className="w-4 h-4 text-emerald-400" /> Standalone Flagship Shows
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {standaloneShows.map((s) => (
            <ShowCard key={s.id} show={s} canManage={canManage} onEdit={() => setEditingShow(s)} onOpenEpisodes={() => onNavigate({ page: 'episodes' })} />
          ))}
        </div>
      </div>

      {/* Configurable Template & Clipping Strategy Modal */}
      {editingShow && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="hud-card w-full max-w-lg p-5 border-t-2" style={{ borderTopColor: editingShow.brand_color }}>
            <h3 className="font-display text-base font-bold text-white mb-1">
              Configure Template — {editingShow.title}
            </h3>
            <p className="text-xs text-slate-400 mb-4">
              Required deliverable quotas and default Clip Factory framing strategy for new episodes.
            </p>
            <div className="grid grid-cols-2 gap-3 text-xs mb-4">
              {(['long_form', 'trailer', 'short_clip', 'thumbnail', 'promo'] as const).map((k) => (
                <label key={k} className="block">
                  <span className="text-slate-400 uppercase text-[10px] tracking-wider">{k.replace('_', ' ')}</span>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={editingShow.deliverable_template[k] ?? 0}
                    onChange={(e) =>
                      setEditingShow({
                        ...editingShow,
                        deliverable_template: { ...editingShow.deliverable_template, [k]: Number(e.target.value) },
                      })
                    }
                    className="mt-1 w-full px-2.5 py-1.5 rounded bg-[#070A12] border border-slate-700"
                  />
                </label>
              ))}
              <div className="block">
                <span className="text-slate-400 uppercase text-[10px] tracking-wider block mb-1">Default Clip Framing</span>
                <Select
                  value={editingShow.clipping_strategy.defaultFraming || 'active_speaker'}
                  onChange={(val) =>
                    setEditingShow({
                      ...editingShow,
                      clipping_strategy: { ...editingShow.clipping_strategy, defaultFraming: val },
                    })
                  }
                  className="w-full"
                  options={[
                    { value: 'active_speaker', label: 'Active Speaker' },
                    { value: 'split_2up', label: '2-Presenter Split (9:16)' },
                    { value: 'panel_safe', label: '7-Person Panel Safe' },
                  ]}
                />
              </div>
            </div>
            <label className="block text-xs mb-4">
              <span className="text-slate-400 uppercase text-[10px] tracking-wider">AI Highlight Prompt Strategy</span>
              <textarea
                rows={3}
                value={editingShow.clipping_strategy.promptHint || ''}
                onChange={(e) =>
                  setEditingShow({
                    ...editingShow,
                    clipping_strategy: { ...editingShow.clipping_strategy, promptHint: e.target.value },
                  })
                }
                className="mt-1 w-full px-2.5 py-1.5 rounded bg-[#070A12] border border-slate-700"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button onClick={() => setEditingShow(null)} className="px-3 py-1.5 rounded bg-slate-800 text-xs text-slate-300 cursor-pointer">
                Cancel
              </button>
              <button
                onClick={handleSaveTemplate}
                className="px-4 py-1.5 rounded bg-emerald-400 text-[#070A12] font-bold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" /> Save Template
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ShowCard({
  show,
  canManage,
  onEdit,
  onOpenEpisodes,
}: {
  show: ShowItem;
  canManage: boolean;
  onEdit: () => void;
  onOpenEpisodes: () => void;
}) {
  return (
    <div
      className="rounded-xl bg-[#0A101D] border border-slate-800 p-4 flex flex-col justify-between gap-3"
      style={{ borderTopColor: show.brand_color, borderTopWidth: '3px' }}
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            {show.logo_path && (
              <img src={show.logo_path} alt={show.title} className="h-9 w-auto max-w-[72px] object-contain rounded bg-[#070A12] p-1 border border-slate-800" />
            )}
            <div>
              <span className="text-[10px] font-mono-tc font-bold px-1.5 py-0.5 rounded" style={{ backgroundColor: `${show.brand_color}22`, color: show.brand_color }}>
                {show.short_name}
              </span>
              <h3 className="font-display font-bold text-sm text-white mt-1">{show.title}</h3>
            </div>
          </div>
          <span className="font-mono-tc text-sm font-bold" style={{ color: show.brand_color }}>
            {show.completionPct}%
          </span>
        </div>

        <p className="text-xs text-slate-400 mt-2 line-clamp-2">{show.format || show.description}</p>

        {/* Season Progress Bars */}
        <div className="mt-3 space-y-1.5">
          {show.seasons.map((sea) => (
            <div key={sea.id} className="text-[11px]">
              <div className="flex justify-between text-slate-400 mb-0.5">
                <span>{sea.title}</span>
                <span className="font-mono-tc">{sea.episodeCount} eps · {sea.completionPct}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div className="h-full rounded-full transition-all duration-500" style={{ width: `${sea.completionPct}%`, backgroundColor: show.brand_color }} />
              </div>
            </div>
          ))}
        </div>

        {/* Configurable Template Summary */}
        <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex flex-wrap gap-1.5 text-[10px] font-mono-tc text-slate-300">
          <span className="px-1.5 py-0.5 rounded bg-slate-800">LF: {show.deliverable_template.long_form ?? 1}</span>
          <span className="px-1.5 py-0.5 rounded bg-slate-800">Clips: {show.deliverable_template.short_clip ?? 6}</span>
          <span className="px-1.5 py-0.5 rounded bg-slate-800">Thumbs: {show.deliverable_template.thumbnail ?? 2}</span>
          <span className="px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 flex items-center gap-1">
            <Scissors className="w-2.5 h-2.5" /> {show.clipping_strategy.defaultFraming || 'auto'}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2 pt-1">
        <button
          onClick={onOpenEpisodes}
          className="flex-1 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs text-white font-medium cursor-pointer"
        >
          View Episodes
        </button>
        {canManage && (
          <button
            onClick={onEdit}
            className="px-2.5 py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs text-slate-300 cursor-pointer"
          >
            Template
          </button>
        )}
      </div>
    </div>
  );
}
