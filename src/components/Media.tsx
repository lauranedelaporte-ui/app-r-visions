import { useRef, useState } from 'react';
import { Mic, Square, Trash2, ImagePlus } from 'lucide-react';
import { useFileUrl } from '@/db/hooks';
import { resizeImage, saveFile } from '@/db/actions';
import { db } from '@/db/db';
import type { ID } from '@/db/types';
import { toast } from '@/lib/events';
import { ask } from '@/lib/dialog';
import { embedded } from '@/lib/host';

export function StoredImage({ id, className }: { id: ID; className?: string }) {
  const url = useFileUrl(id);
  if (!url) return <div className={className + ' animate-pulse bg-soft'} />;
  return <img src={url} alt="" className={className} loading="lazy" />;
}

export function StoredAudio({ id }: { id: ID }) {
  const url = useFileUrl(id);
  if (!url) return null;
  return <audio controls src={url} className="h-10 w-full" />;
}

/** Enregistrement d'une note vocale (MediaRecorder — iOS 14.5+). */
export function VoiceRecorder({ ownerType, ownerId, onSaved }: { ownerType: 'goal' | 'journal'; ownerId?: ID; onSaved: (fileId: ID) => void }) {
  const [rec, setRec] = useState<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  // Le micro est bloqué dans un artefact claude.ai : pas de bouton qui ne marcherait pas.
  if (embedded) return null;
  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ['audio/mp4', 'audio/webm', 'audio/ogg'].find((m) => MediaRecorder.isTypeSupported?.(m));
      const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunks.current = [];
      r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      r.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks.current, { type: r.mimeType || 'audio/mp4' });
        const id = await saveFile(blob, `note-vocale-${new Date().toISOString()}`, ownerType, ownerId);
        onSaved(id);
        toast('Note vocale enregistrée 🎙️', 'good');
      };
      r.start();
      setRec(r);
    } catch {
      toast('Micro indisponible : autorise l’accès au micro dans les réglages du navigateur.', 'warn');
    }
  };
  return rec ? (
    <button className="btn-danger btn-sm" onClick={() => { rec.stop(); setRec(null); }}>
      <Square size={14} className="fill-white" /> Arrêter l’enregistrement
    </button>
  ) : (
    <button className="btn-soft btn-sm" onClick={start}><Mic size={14} /> Note vocale</button>
  );
}

export function ImageUpload({ ownerType, ownerId, onSaved, label = 'Ajouter une photo' }: { ownerType: 'goal' | 'vision' | 'project' | 'journal'; ownerId?: ID; onSaved: (fileId: ID) => void; label?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={ref} type="file" accept="image/*" hidden onChange={async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        const id = await saveFile(await resizeImage(f), f.name, ownerType, ownerId);
        onSaved(id);
        e.target.value = '';
      }} />
      <button className="btn-soft btn-sm" onClick={() => ref.current?.click()}><ImagePlus size={14} /> {label}</button>
    </>
  );
}

export function DeleteFileButton({ id, onDeleted }: { id: ID; onDeleted: () => void }) {
  return (
    <button className="btn-ghost btn-sm text-bad" onClick={async () => { if (await ask('Supprimer ce fichier ?', { danger: true })) { await db.files.delete(id); onDeleted(); } }}>
      <Trash2 size={14} />
    </button>
  );
}
