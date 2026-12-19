#!/usr/bin/env python3
"""Ajoute une vidéo YouTube à la base de connaissances (knowledge/).

    python3 tools/ajout_video.py <lien YouTube> [options]

Étapes :
  1. récupère titre / chaîne / date (yt-dlp, sinon oEmbed YouTube) ;
  2. récupère la transcription (youtube-transcript-api, sinon sous-titres yt-dlp) ;
  3. la nettoie (balises [Musique], doublons des sous-titres auto, espaces) et la
     découpe en paragraphes horodatés ;
  4. l'enregistre dans knowledge/videos/<titre>--<id>.md ;
  5. ajoute ou met à jour l'entrée de la vidéo dans knowledge/INDEX.md.

Les 5 idées clés ne sont pas inventées par le script : passez-les avec --idee
(jusqu'à 5 fois) ou complétez-les ensuite à la main / avec Claude.

Dépendances : pip install -r tools/requirements.txt
"""

from __future__ import annotations

import argparse
import datetime as dt
import glob
import html
import json
import os
import re
import sys
import tempfile
import unicodedata
import urllib.parse
import urllib.request
from dataclasses import dataclass, field

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOSSIER_VIDEOS = os.path.join(RACINE, "knowledge", "videos")
FICHIER_INDEX = os.path.join(RACINE, "knowledge", "INDEX.md")
DEBUT_INDEX = "<!-- VIDEOS:DEBUT -->"
FIN_INDEX = "<!-- VIDEOS:FIN -->"
VIDE_INDEX = "_Aucune vidéo pour l'instant._"
A_COMPLETER = "_à compléter_"
NB_IDEES = 5


@dataclass
class Segment:
    debut: float  # secondes
    texte: str


@dataclass
class Video:
    id: str
    lien: str
    titre: str = ""
    chaine: str = ""
    date_publication: str = ""
    duree: int | None = None
    langue: str = ""
    type_sous_titres: str = ""  # "manuels" ou "automatiques"
    source_transcription: str = ""
    segments: list[Segment] = field(default_factory=list)


# --------------------------------------------------------------------------- lien


def extraire_id(lien: str) -> str:
    """Accepte watch?v=, youtu.be/, shorts/, live/, embed/ ou un identifiant nu."""
    lien = lien.strip()
    if re.fullmatch(r"[A-Za-z0-9_-]{11}", lien):
        return lien
    url = urllib.parse.urlparse(lien if "://" in lien else "https://" + lien)
    hote = (url.hostname or "").lower()
    if hote.endswith("youtu.be"):
        candidat = url.path.lstrip("/").split("/")[0]
    elif "youtube" in hote:
        params = urllib.parse.parse_qs(url.query)
        if "v" in params:
            candidat = params["v"][0]
        else:
            m = re.match(r"/(?:shorts|live|embed|v)/([^/?#]+)", url.path)
            candidat = m.group(1) if m else ""
    else:
        candidat = ""
    if not re.fullmatch(r"[A-Za-z0-9_-]{11}", candidat):
        raise ValueError(f"Lien YouTube non reconnu : {lien}")
    return candidat


# ------------------------------------------------------------------ métadonnées


def metadonnees_ytdlp(video: Video) -> bool:
    try:
        import yt_dlp  # type: ignore
    except ImportError:
        return False
    try:
        with yt_dlp.YoutubeDL({"quiet": True, "no_warnings": True, "skip_download": True}) as ydl:
            info = ydl.extract_info(video.lien, download=False)
    except Exception as e:  # noqa: BLE001
        print(f"  yt-dlp (métadonnées) : échec — {e}", file=sys.stderr)
        return False
    video.titre = info.get("title") or video.titre
    video.chaine = info.get("channel") or info.get("uploader") or video.chaine
    date = info.get("upload_date") or ""
    if re.fullmatch(r"\d{8}", date):
        video.date_publication = f"{date[:4]}-{date[4:6]}-{date[6:]}"
    video.duree = info.get("duration")
    return True


def metadonnees_oembed(video: Video) -> bool:
    url = "https://www.youtube.com/oembed?format=json&url=" + urllib.parse.quote(video.lien, safe="")
    try:
        with urllib.request.urlopen(url, timeout=15) as r:
            info = json.load(r)
    except Exception as e:  # noqa: BLE001
        print(f"  oEmbed : échec — {e}", file=sys.stderr)
        return False
    video.titre = video.titre or info.get("title", "")
    video.chaine = video.chaine or info.get("author_name", "")
    return True


# ---------------------------------------------------------------- transcription


def transcription_api(video: Video, langues: list[str]) -> bool:
    try:
        from youtube_transcript_api import YouTubeTranscriptApi  # type: ignore
    except ImportError:
        return False
    try:
        if hasattr(YouTubeTranscriptApi, "list_transcripts"):  # versions < 1.0
            liste = YouTubeTranscriptApi.list_transcripts(video.id)
        else:  # versions >= 1.0
            liste = YouTubeTranscriptApi().list(video.id)
        try:
            t = liste.find_manually_created_transcript(langues)
        except Exception:  # noqa: BLE001
            t = liste.find_transcript(langues)
        brut = t.fetch()
    except Exception as e:  # noqa: BLE001
        print(f"  youtube-transcript-api : échec — {type(e).__name__}: {str(e).splitlines()[0] if str(e) else ''}",
              file=sys.stderr)
        return False
    if hasattr(brut, "to_raw_data"):
        brut = brut.to_raw_data()
    video.segments = [Segment(float(s["start"]), s["text"]) for s in brut]
    video.langue = t.language_code
    video.type_sous_titres = "automatiques" if t.is_generated else "manuels"
    video.source_transcription = "youtube-transcript-api"
    return bool(video.segments)


def _secondes(horodatage: str) -> float:
    parties = [float(x) for x in horodatage.replace(",", ".").split(":")]
    total = 0.0
    for x in parties:
        total = total * 60 + x
    return total


def lire_vtt(contenu: str) -> list[Segment]:
    segments: list[Segment] = []
    for bloc in re.split(r"\n\s*\n", contenu.replace("\r\n", "\n")):
        lignes = bloc.strip().split("\n")
        for i, ligne in enumerate(lignes):
            m = re.match(r"([\d:.,]+)\s+-->\s+([\d:.,]+)", ligne)
            if m:
                texte = " ".join(lignes[i + 1:])
                texte = re.sub(r"<[^>]+>", "", texte)  # balises de minutage <00:00:01.000><c>
                if texte.strip():
                    segments.append(Segment(_secondes(m.group(1)), html.unescape(texte)))
                break
    return segments


def transcription_ytdlp(video: Video, langues: list[str]) -> bool:
    try:
        import yt_dlp  # type: ignore
    except ImportError:
        return False
    with tempfile.TemporaryDirectory() as tmp:
        for auto in (False, True):
            opts = {
                "quiet": True, "no_warnings": True, "skip_download": True,
                "writesubtitles": not auto, "writeautomaticsub": auto,
                "subtitleslangs": langues, "subtitlesformat": "vtt",
                "outtmpl": os.path.join(tmp, "%(id)s.%(ext)s"),
            }
            try:
                with yt_dlp.YoutubeDL(opts) as ydl:
                    ydl.download([video.lien])
            except Exception as e:  # noqa: BLE001
                print(f"  yt-dlp (sous-titres) : échec — {e}", file=sys.stderr)
                continue
            fichiers = glob.glob(os.path.join(tmp, "*.vtt"))
            # respecter l'ordre de préférence des langues
            fichiers.sort(key=lambda f: next((i for i, l in enumerate(langues) if f".{l}" in os.path.basename(f)), 99))
            if fichiers:
                with open(fichiers[0], encoding="utf-8") as f:
                    video.segments = lire_vtt(f.read())
                video.langue = os.path.basename(fichiers[0]).split(".")[-2]
                video.type_sous_titres = "automatiques" if auto else "manuels"
                video.source_transcription = "yt-dlp"
                if video.segments:
                    return True
    return False


# -------------------------------------------------------------------- nettoyage

BRUIT = re.compile(
    r"\[(?:musique|music|applaudissements|applause|rires|laughter|inaudible|bruit|"
    r"silence|sous-titres?[^\]]*|__)\]|♪+|&nbsp;|>>",
    re.IGNORECASE,
)


def nettoyer(segments: list[Segment]) -> list[Segment]:
    """Supprime le bruit et les répétitions typiques des sous-titres automatiques."""
    propres: list[Segment] = []
    precedent = ""
    for s in segments:
        t = html.unescape(s.texte).replace("\n", " ")
        t = BRUIT.sub(" ", t)
        t = re.sub(r"\s+", " ", t).strip()
        if not t:
            continue
        # Sous-titres auto « défilants » : la ligne reprend la fin de la précédente.
        if precedent and t.startswith(precedent):
            t = t[len(precedent):].strip()
        else:
            mots_prec, mots = precedent.split(), t.split()
            for n in range(min(len(mots_prec), len(mots)), 0, -1):
                if mots_prec[-n:] == mots[:n]:
                    t = " ".join(mots[n:])
                    break
        if t:
            propres.append(Segment(s.debut, t))
            precedent = t
    return propres


def paragraphes(segments: list[Segment], taille: int = 700) -> list[tuple[float, str]]:
    """Regroupe les segments en paragraphes d'environ `taille` caractères,
    coupés de préférence en fin de phrase."""
    resultat: list[tuple[float, str]] = []
    debut, courant = None, []
    longueur = 0
    for s in segments:
        if debut is None:
            debut = s.debut
        courant.append(s.texte)
        longueur += len(s.texte) + 1
        fin_phrase = s.texte.rstrip().endswith((".", "?", "!", "…"))
        if longueur >= taille and fin_phrase or longueur >= taille * 1.6:
            resultat.append((debut, " ".join(courant)))
            debut, courant, longueur = None, [], 0
    if courant:
        resultat.append((debut or 0.0, " ".join(courant)))
    return [(d, re.sub(r"\s+", " ", t).strip()) for d, t in resultat]


# ---------------------------------------------------------------------- fichiers


def slug(texte: str, max_len: int = 60) -> str:
    texte = unicodedata.normalize("NFKD", texte).encode("ascii", "ignore").decode()
    texte = re.sub(r"[^a-zA-Z0-9]+", "-", texte).strip("-").lower()
    return texte[:max_len].rstrip("-") or "video"


def hms(secondes: float) -> str:
    s = int(secondes)
    return f"{s // 3600}:{s % 3600 // 60:02d}:{s % 60:02d}" if s >= 3600 else f"{s // 60:02d}:{s % 60:02d}"


def fichier_existant(video_id: str) -> str | None:
    trouves = glob.glob(os.path.join(DOSSIER_VIDEOS, f"*--{video_id}.md"))
    return trouves[0] if trouves else None


def ecrire_transcription(video: Video, idees: list[str]) -> str:
    chemin = fichier_existant(video.id) or os.path.join(
        DOSSIER_VIDEOS, f"{slug(video.titre)}--{video.id}.md")
    lignes_idees = [f"{i}. {idees[i - 1] if i <= len(idees) else A_COMPLETER}" for i in range(1, NB_IDEES + 1)]
    corps = []
    for debut, texte in paragraphes(video.segments):
        lien_t = f"https://www.youtube.com/watch?v={video.id}&t={int(debut)}s"
        corps.append(f"**[{hms(debut)}]({lien_t})** {texte}")

    contenu = "\n".join([
        f"# {video.titre or video.id}",
        "",
        f"- **Chaîne :** {video.chaine or 'inconnue'}",
        f"- **Lien :** {video.lien}",
        f"- **Publiée le :** {video.date_publication or 'inconnu'}",
        f"- **Durée :** {hms(video.duree) if video.duree else 'inconnue'}",
        f"- **Transcription :** sous-titres {video.type_sous_titres} ({video.langue}), via {video.source_transcription}",
        f"- **Ajoutée le :** {dt.date.today().isoformat()}",
        "",
        "> ⚠️ Contenu d'une vidéo, **non vérifié**. Ne rien en tirer comme vérité sans recoupement",
        "> avec une source fiable (loi, impots.gouv.fr, notaires.fr…) — voir `knowledge/SYNTHESE.md`.",
        *([
            "> Sous-titres automatiques : chiffres, noms propres et termes juridiques peuvent être mal transcrits.",
        ] if video.type_sous_titres == "automatiques" else []),
        "",
        "## Idées clés",
        "",
        *lignes_idees,
        "",
        "## Transcription",
        "",
        "\n\n".join(corps),
        "",
    ])
    with open(chemin, "w", encoding="utf-8") as f:
        f.write(contenu)
    return chemin


def idees_existantes(chemin: str) -> list[str]:
    """Récupère les idées déjà renseignées dans une fiche (pour ne pas les écraser)."""
    if not os.path.exists(chemin):
        return []
    with open(chemin, encoding="utf-8") as f:
        texte = f.read()
    m = re.search(r"## Idées clés\n\n((?:\d+\. .*\n?)+)", texte)
    if not m:
        return []
    idees = [re.sub(r"^\d+\. ", "", l).strip() for l in m.group(1).strip().split("\n")]
    return [i for i in idees if i and i != A_COMPLETER]


def mettre_a_jour_index(video: Video, chemin_fiche: str, idees: list[str]) -> None:
    if os.path.exists(FICHIER_INDEX):
        with open(FICHIER_INDEX, encoding="utf-8") as f:
            index = f.read()
    else:
        index = f"# Index des vidéos\n\n{DEBUT_INDEX}\n{FIN_INDEX}\n"
    if DEBUT_INDEX not in index or FIN_INDEX not in index:
        index = index.rstrip() + f"\n\n{DEBUT_INDEX}\n{FIN_INDEX}\n"

    relatif = os.path.relpath(chemin_fiche, os.path.dirname(FICHIER_INDEX)).replace(os.sep, "/")
    entree = "\n".join([
        f"<!-- video:{video.id} -->",
        f"### [{video.titre or video.id}]({video.lien})",
        f"- **Chaîne :** {video.chaine or 'inconnue'}",
        f"- **Lien :** {video.lien}",
        f"- **Transcription :** [{relatif}]({relatif})",
        "- **5 idées clés :**",
        *[f"  {i}. {idees[i - 1] if i <= len(idees) else A_COMPLETER}" for i in range(1, NB_IDEES + 1)],
        f"<!-- /video:{video.id} -->",
    ])

    avant, reste = index.split(DEBUT_INDEX, 1)
    milieu, apres = reste.split(FIN_INDEX, 1)
    motif = re.compile(rf"<!-- video:{re.escape(video.id)} -->.*?<!-- /video:{re.escape(video.id)} -->", re.S)
    if motif.search(milieu):
        milieu = motif.sub(lambda _: entree, milieu)
    else:
        milieu = milieu.replace(VIDE_INDEX, "").strip()
        milieu = (milieu + "\n\n" + entree) if milieu else entree
    index = f"{avant}{DEBUT_INDEX}\n{milieu.strip()}\n{FIN_INDEX}{apres}"
    with open(FICHIER_INDEX, "w", encoding="utf-8") as f:
        f.write(index)


# -------------------------------------------------------------------------- main


def main() -> int:
    p = argparse.ArgumentParser(description="Ajoute la transcription d'une vidéo YouTube à knowledge/.")
    p.add_argument("lien", help="lien YouTube (watch, youtu.be, shorts…) ou identifiant de 11 caractères")
    p.add_argument("--langues", default="fr,en", help="langues préférées, par ordre (défaut : fr,en)")
    p.add_argument("--idee", action="append", default=[], metavar="TEXTE",
                   help=f"une idée clé (répéter jusqu'à {NB_IDEES} fois)")
    p.add_argument("--titre", help="forcer le titre")
    p.add_argument("--chaine", help="forcer le nom de la chaîne")
    p.add_argument("--force", action="store_true", help="retranscrire même si la vidéo est déjà présente")
    args = p.parse_args()

    try:
        video_id = extraire_id(args.lien)
    except ValueError as e:
        print(e, file=sys.stderr)
        return 2
    if len(args.idee) > NB_IDEES:
        print(f"Au plus {NB_IDEES} idées clés.", file=sys.stderr)
        return 2

    existant = fichier_existant(video_id)
    if existant and not args.force:
        print(f"Déjà présente : {os.path.relpath(existant, RACINE)} (utiliser --force pour la refaire).")
        return 0

    video = Video(id=video_id, lien=f"https://www.youtube.com/watch?v={video_id}")
    langues = [l.strip() for l in args.langues.split(",") if l.strip()]

    print(f"Vidéo {video_id}")
    print("- métadonnées…")
    metadonnees_ytdlp(video) or metadonnees_oembed(video)
    video.titre = args.titre or video.titre
    video.chaine = args.chaine or video.chaine

    print("- transcription…")
    if not (transcription_api(video, langues) or transcription_ytdlp(video, langues)):
        print("Aucune transcription récupérée. Vérifier que la vidéo a des sous-titres et que "
              "youtube-transcript-api ou yt-dlp est installé (pip install -r tools/requirements.txt).",
              file=sys.stderr)
        return 1

    video.segments = nettoyer(video.segments)
    os.makedirs(DOSSIER_VIDEOS, exist_ok=True)
    idees = args.idee or (idees_existantes(existant) if existant else [])
    chemin = ecrire_transcription(video, idees)
    mettre_a_jour_index(video, chemin, idees)

    print(f"- enregistrée : {os.path.relpath(chemin, RACINE)}")
    print(f"- INDEX.md mis à jour")
    if len(idees) < NB_IDEES:
        print(f"À faire : compléter les {NB_IDEES} idées clés (fiche + INDEX.md), puis reporter "
              "les règles recoupées dans knowledge/SYNTHESE.md.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
