FROM mcr.microsoft.com/devcontainers/base:ubuntu
# gitleaks for the pre-commit hook (lefthook.yml), copied from the official image (multi-arch index digest).
COPY --from=ghcr.io/gitleaks/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f /usr/bin/gitleaks /usr/local/bin/gitleaks
# System libraries and fonts for Playwright's Chromium (pnpm test:e2e): the list of
# `playwright install-deps --dry-run chromium` on this Ubuntu release. The browser itself is downloaded by the script.
RUN apt-get update && apt-get install -y --no-install-recommends \
    libasound2t64 libatk-bridge2.0-0t64 libatk1.0-0t64 libatspi2.0-0t64 libcairo2 libcups2t64 libdbus-1-3 libdrm2 \
    libgbm1 libglib2.0-0t64 libnspr4 libnss3 libpango-1.0-0 libx11-6 libxcb1 libxcomposite1 libxdamage1 libxext6 \
    libxfixes3 libxkbcommon0 libxrandr2 \
    xvfb fonts-noto-color-emoji fonts-unifont libfontconfig1 libfreetype6 xfonts-cyrillic xfonts-scalable \
    fonts-liberation fonts-ipafont-gothic fonts-wqy-zenhei fonts-tlwg-loma-otf fonts-freefont-ttf \
    && rm -rf /var/lib/apt/lists/*
# The sign-ins volume (devcontainer.json "mounts"): an empty volume takes the content and owner of this folder the first
# time it is mounted. Only vscode reads it: gh's token and Claude Code's sign-in are plain text there.
RUN mkdir -p /home/vscode/.sign-ins/gh /home/vscode/.sign-ins/.config/git /home/vscode/.sign-ins/.claude \
    && chown -R vscode:vscode /home/vscode/.sign-ins && chmod 700 /home/vscode/.sign-ins
# The agent never needs root after the build; the owner can still use `docker exec -u root`. Docker-in-Docker makes
# root reachable all the same (README "Sandbox").
RUN rm /etc/sudoers.d/vscode
