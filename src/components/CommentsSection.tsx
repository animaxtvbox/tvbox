import React, { useEffect, useState } from 'react';
import { Eye, MessageSquare, Send } from 'lucide-react';
import { apiGetComments, apiPostComment } from '../lib/staticApi';
import { getStoredUsername, setStoredUsername } from '../lib/storage';
import type { EpisodeComment } from '../types';

interface CommentsSectionProps {
  epSlug: string;
  epTitle: string;
}

export const CommentsSection: React.FC<CommentsSectionProps> = ({ epSlug, epTitle }) => {
  const [comments, setComments] = useState<EpisodeComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [author, setAuthor] = useState(() => getStoredUsername() || '');
  const [text, setText] = useState('');
  const [isSpoiler, setIsSpoiler] = useState(false);
  const [revealedSpoilers, setRevealedSpoilers] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiGetComments(epSlug)
      .then((data) => {
        if (active && Array.isArray(data.comments)) {
          setComments(data.comments);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [epSlug]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanAuthor = author.trim();
    const cleanText = text.trim();
    if (cleanAuthor.length < 2 || cleanText.length < 2) {
      setError('Ingresa tu nombre y un comentario de al menos 2 caracteres.');
      return;
    }

    setSubmitting(true);
    try {
      setStoredUsername(cleanAuthor);
      const data = await apiPostComment(epSlug, {
        author: cleanAuthor,
        text: cleanText,
        isSpoiler,
      });
      if (data.error) {
        setError(data.error);
      } else if (Array.isArray(data.comments)) {
        setComments(data.comments);
        setText('');
        setIsSpoiler(false);
      }
    } catch {
      setError('Error de conexión al publicar comentario.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="mt-8 border-t border-white/10 pt-8">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <MessageSquare className="h-5 w-5 text-rose-500" />
          <h3 className="font-display text-lg font-semibold text-white">
            Comentarios del episodio
          </h3>
          <span className="font-mono-num text-xs text-zinc-400">({comments.length})</span>
        </div>
        <span className="hidden sm:inline truncate max-w-xs text-xs text-zinc-500">{epTitle}</span>
      </div>

      <form onSubmit={handleSubmit} className="mt-5 space-y-3 rounded-xl border border-white/10 bg-[#12121a] p-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <input
            type="text"
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            placeholder="Tu nombre o apodo"
            maxLength={40}
            className="rounded-lg border border-white/10 bg-[#09090d] px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none"
          />
          <div className="sm:col-span-2 flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#09090d] px-3.5 py-2">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={isSpoiler}
                onChange={(e) => setIsSpoiler(e.target.checked)}
                className="h-4 w-4 rounded accent-rose-600"
              />
              <span>Marcar comentario con spoiler</span>
            </label>
            <span className="font-mono-num text-[11px] text-zinc-500">{text.length}/600</span>
          </div>
        </div>

        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Comparte tu opinión sobre el doblaje latino o este episodio..."
          rows={3}
          maxLength={600}
          className="w-full rounded-lg border border-white/10 bg-[#09090d] px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-rose-500 focus:outline-none"
        />

        {error && <p className="text-xs text-rose-400">{error}</p>}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50 cursor-pointer"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{submitting ? 'Publicando...' : 'Publicar comentario'}</span>
          </button>
        </div>
      </form>

      <div className="mt-6 space-y-4">
        {loading ? (
          <p className="text-sm text-zinc-500">Cargando comentarios...</p>
        ) : comments.length === 0 ? (
          <p className="text-sm text-zinc-400">
            Sé el primero en comentar este episodio en español latino.
          </p>
        ) : (
          comments.map((c) => {
            const hiddenSpoiler = c.isSpoiler && !revealedSpoilers[c.id];
            return (
              <article key={c.id} className="flex gap-3.5 border-b border-white/5 pb-4">
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-bold text-white"
                  style={{ backgroundColor: c.avatarColor }}
                  aria-hidden="true"
                >
                  {c.author.slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-semibold text-zinc-100">{c.author}</span>
                    <span aria-hidden="true" className="text-zinc-600">·</span>
                    <time className="font-mono-num text-zinc-500">
                      {new Date(c.createdAt).toLocaleString('es-MX', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </time>
                    {c.isSpoiler && (
                      <>
                        <span aria-hidden="true" className="text-zinc-600">·</span>
                        <span className="text-amber-400">Spoiler</span>
                      </>
                    )}
                  </div>

                  {hiddenSpoiler ? (
                    <button
                      type="button"
                      onClick={() => setRevealedSpoilers((prev) => ({ ...prev, [c.id]: true }))}
                      className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-zinc-300 hover:bg-white/10 cursor-pointer"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Mostrar comentario con spoiler</span>
                    </button>
                  ) : (
                    <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-zinc-300">
                      {c.text}
                    </p>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>
    </section>
  );
};
