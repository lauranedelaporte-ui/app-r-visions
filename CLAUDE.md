# CLAUDE.md

## Base de connaissances (`knowledge/`)

**Avant toute decision de calcul, de scoring ou de contenu, lis knowledge/SYNTHESE.md. Ne presente jamais une idee d'une video comme une verite sans la recouper avec une source fiable (loi, impots.gouv, notaires).**

- `knowledge/videos/` : une transcription markdown par vidéo YouTube.
- `knowledge/INDEX.md` : liste des vidéos (titre, chaîne, lien, 5 idées clés).
- `knowledge/SYNTHESE.md` : règles, formules et stratégies par thème, chacune avec sa source vidéo, son recoupement et son statut (✅ vérifié, ⚠️ à vérifier, ❌ contredit, 🕒 daté).
- Ajouter une vidéo : `pip install -r tools/requirements.txt` puis `python3 tools/ajout_video.py <lien YouTube>`. Compléter ensuite les 5 idées clés (fiche + INDEX) et reporter dans SYNTHESE.md uniquement ce qui a été recoupé, ou le marquer ⚠️.
