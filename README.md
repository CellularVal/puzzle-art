# Puzzle Art

Jeu Android de puzzle avec des chefs-d'œuvre de la peinture (usage familial, non commercial).

- `app/src/main/assets/www/` : le jeu (HTML/JS), affiché dans une WebView Android.
- `tools/artists.json` : la liste des peintres (ordre de déblocage) et les réglages.
- `tools/fetch_art.py` : récupère les œuvres du domaine public sur Wikidata / Wikimedia Commons, avec titre, date et contexte (Wikipédia, FR/EN).
- `.github/workflows/build.yml` : à chaque push sur `main`, GitHub récupère les images, compile l'APK signé et le publie sur la branche `output`.

Images : Wikimedia Commons (domaine public). Textes : Wikipédia (CC BY-SA).
