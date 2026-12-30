# Deploying on Dokploy

You need a server with Dokploy, a domain, and this repository on GitHub or another Git host. The game is only files, served by nginx: there is no database, no password and nothing to set.

## First deploy

Newer versions of Dokploy have some of these tabs inside **Settings**: **Domains** is under **Networking** there.

1. **Push the repository.** On GitHub, make an empty repository, then:

       git remote add origin git@github.com:YOU/empire-of-blood.git
       git push -u origin main

2. **Point the domain at the server** with an A record, such as `empire.example.com`. Do this first, so that Traefik can get a certificate.

3. **Create the service.** In a Dokploy project, create a **Compose** service of type **Docker Compose**. Not Stack, which can't build images. In the **General** tab, under **Provider**, choose the repository and the branch `main`, with compose path `./docker-compose.yml`.

4. **Add the domain** in the **Domains** tab, with **Add Domain**: service `game`, your domain, container port `8080`, HTTPS on, certificate from Let's Encrypt.

5. **Deploy**, then open your domain. The version at the lower right of the title screen should match `web/version.js`.

6. **Check the link preview** by sending the link to yourself in Discord. The picture's address is filled in from your domain, so there is nothing to set.

## Update

The server doesn't compile the game; it serves the `web` folder as committed. So after changing anything in `src/`:

1. Run `./build.sh`, and commit `web/empire.wasm.js` with your change.
2. Push to `main`, and press **Deploy** or turn on **Autodeploy**.

Players get the new version when they reload the page.

## Saved games

Saves live in each player's browser, not on the server, so there is nothing to back up and a deploy doesn't touch them. They belong to the address: if you move the game to another domain, players have to use **Back up all to a file** on the old one first, and **Restore from a file** on the new one.

## If something goes wrong

- **404 or Bad Gateway:** check the domain's service and port, and redeploy. Domains only take effect on a deploy.
- **No certificate:** the domain doesn't point at the server yet, or ports 80 and 443 are closed.
- **The version went up but the game didn't change:** `./build.sh` wasn't run before the commit.
- **An old link preview, or none:** Discord remembers previews for a while. Add `?1` to the link to see a fresh one.

## Try it on your own computer

    docker build -t empire-of-blood .
    docker run --rm -p 127.0.0.1:8080:8080 empire-of-blood

Then open http://localhost:8080.
