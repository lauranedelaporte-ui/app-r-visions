#!/usr/bin/env python3
"""Crée la fiche + l'entrée INDEX d'une vidéo à partir d'un fichier JSON déjà préparé
(cas où YouTube bloque le téléchargement : transcription lue dans Chrome).

    python3 tools/ajout_depuis_notes.py notes.json

JSON : {id, titre, chaine, duree, date, idees:[5], segments:[["mm:ss","texte"],...], note}
"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ajout_video as av

def sec(h):
    p = [int(x) for x in h.split(":")]
    return p[0]*3600+p[1]*60+p[2] if len(p) == 3 else p[0]*60+p[1]

d = json.load(open(sys.argv[1], encoding="utf-8"))
v = av.Video(id=d["id"], lien=f"https://youtu.be/{d['id']}", titre=d["titre"], chaine=d.get("chaine", ""),
             date_publication=d.get("date", ""), duree=d.get("duree"), langue="fr",
             type_sous_titres="automatiques",
             source_transcription=d.get("note", "panneau « Transcription » de YouTube lu dans Chrome"))
v.segments = [av.Segment(sec(h), t) for h, t in d["segments"]]
chemin = av.ecrire_transcription(v, d["idees"])
av.mettre_a_jour_index(v, chemin, d["idees"])
print(chemin)
