# Extractor deployment (job service)

The extractor runs as `recipe-extractor.service` on `challenger.home`, the same
machine as the Recipetor app, and listens on `127.0.0.1:8099` only. See "Current
deployment" in `SERVER.md` for the whole picture.

## Set it up

Run these on the server, with the repo in `~/recipetor`.

1. Copy the extractor out of the repo, so app deploys don't touch it:

   ```sh
   mkdir -p ~/recipetor-extractor
   cp -r ~/recipetor/extractor/. ~/recipetor-extractor/
   ```

2. Set up the Python environment:

   ```sh
   cd ~/recipetor-extractor && bash setup.sh
   ```

3. Copy `deploy/recipetor-extractor.env.example` to
   `~/.config/recipetor-extractor.env`, fill in `RECIPE_API_TOKEN` and
   `RECIPE_API_KEY`, and set `chmod 600`.

4. Install and start the service:

   ```sh
   sudo cp ~/recipetor-extractor/deploy/recipe-extractor.service /etc/systemd/system/
   sudo systemctl daemon-reload && sudo systemctl enable --now recipe-extractor.service
   ```

5. In the app's `.env`:

   ```sh
   RECIPE_EXTRACTOR_URL=http://127.0.0.1:8099
   RECIPE_EXTRACTOR_TOKEN=<same RECIPE_API_TOKEN>
   ```

6. Check it:

   ```sh
   curl -s http://127.0.0.1:8099/healthz
   ```

## Update it

App deploys leave the extractor alone. After changing `extractor/`:

```sh
cp ~/recipetor/extractor/*.py ~/recipetor-extractor/
sudo systemctl restart recipe-extractor
```

## On a different machine from the app

Keep the service on loopback and run `recipe-extractor-tunnel.service` on the
extractor machine. It forwards `127.0.0.1:8099` on the app host to the extractor,
so the app's settings stay the same. To use the LAN directly instead, change
`--host` in the service to the machine's LAN address and allow only the app host
through the firewall.
