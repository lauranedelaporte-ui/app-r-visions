# Vidéos à traiter

Liens reçus mais pas encore transcrits : YouTube bloque les demandes venant du serveur cloud de Claude.
À lancer depuis un ordinateur personnel (puis retirer la ligne une fois la vidéo dans INDEX.md) :

```
pip install -r tools/requirements.txt
grep -oE '^- https://youtu.be/[A-Za-z0-9_-]{11}' knowledge/A_TRAITER.md | cut -c3- | while read u; do python3 tools/ajout_video.py "$u"; done
```

- https://youtu.be/AkDPW1zOg2M
- https://youtu.be/Y1d58joP1F0
- https://youtu.be/cldQGU6XZC4
- https://youtu.be/Z9kp1FZNXE4
- https://youtu.be/TdUosDhQmwQ
- https://youtu.be/yyT5MbPusZA
- https://youtu.be/iBVEZvjpbfE
- https://youtu.be/eYdO38c6jm0
- https://youtu.be/Wl5zraAF6Sw
- https://youtu.be/xS4JWTAQqnE
- https://youtu.be/Ei1c59hUNU0
- https://youtu.be/XyhGCpWCKak
- https://youtu.be/WgEYlRWBF0g
- https://youtu.be/7J9RFBogRF0
- https://youtu.be/pkAQWt7_2Wc
- https://youtu.be/pGNxrDzwngU
- https://youtu.be/N9WTZFw-WhU
