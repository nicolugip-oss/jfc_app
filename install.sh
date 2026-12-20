#!/usr/bin/env bash
# Jesus First Camp App – Installation auf einem Linux-Server (Ubuntu/Debian)
#
# Auf dem Server ausführen:
#   curl -fsSL https://raw.githubusercontent.com/nicolugip-oss/jfc_app/main/install.sh -o install.sh
#   sudo bash install.sh
#
# Das Skript installiert (falls nötig) Docker, holt die App nach /opt/jfc_app,
# fragt Domain, Admin-Passwort und Mail-Zugang ab und startet alles mit HTTPS.
# Danach prüft es, ob die Anmeldung beim Mailserver klappt.
#
#   Update auf die neuste Version (Einstellungen bleiben):  sudo bash /opt/jfc_app/install.sh
#   Einstellungen neu eingeben (Domain, Passwörter, Mail):  sudo bash /opt/jfc_app/install.sh einstellungen
set -euo pipefail

DIR="${JFC_DIR:-/opt/jfc_app}"
REPO="${JFC_REPO:-https://github.com/nicolugip-oss/jfc_app.git}"
MODE="${1:-}"

bold() { printf '\n\033[1m%s\033[0m\n' "$*"; }
ask() {
  local question="$1" default="${2:-}" value
  read -r -p "$question${default:+ [$default]}: " value < /dev/tty
  value="${value#"${value%%[![:space:]]*}"}" # Leerzeichen vorne/hinten weg (z.B. beim Einfügen)
  value="${value%"${value##*[![:space:]]}"}"
  printf '%s' "${value:-$default}"
}
quote() {
  # Wert für die .env in einfache Anführungszeichen setzen
  case "$1" in *"'"*) echo "Bitte kein ' (Apostroph) in Passwörtern oder Adressen verwenden." >&2; exit 1 ;; esac
  printf "'%s'" "$1"
}
# Wert aus der .env lesen, ohne die Datei auszuführen
env_get() {
  [ -f .env ] || return 0
  { grep -E "^$1=" .env || true; } | tail -n 1 | cut -d= -f2- | sed -e "s/^'//" -e "s/'\$//" -e 's/^"//' -e 's/"$//'
}

[ "$(id -u)" -eq 0 ] || { echo "Bitte mit sudo ausführen: sudo bash install.sh"; exit 1; }

bold "Jesus First Camp App – Installation"

if ! command -v docker > /dev/null 2>&1; then
  answer="$(ask "Docker ist nicht installiert. Jetzt installieren? (j/n)" "j")"
  [ "$answer" = "j" ] || { echo "Abgebrochen."; exit 1; }
  curl -fsSL https://get.docker.com | sh
fi
docker compose version > /dev/null 2>&1 || { echo "'docker compose' fehlt – bitte Docker aktualisieren."; exit 1; }
if ! command -v git > /dev/null 2>&1; then
  apt-get update -qq && apt-get install -y -qq git
fi

if [ -d "$DIR/.git" ]; then
  bold "Hole die neuste Version …"
  git -C "$DIR" pull --ff-only
else
  bold "Lade die App nach $DIR …"
  git clone --depth 1 "$REPO" "$DIR"
fi
cd "$DIR"

# Bisherige Werte (falls vorhanden) als Vorschläge
DOMAIN="$(env_get DOMAIN)"
ADMIN_PASSWORD="$(env_get ADMIN_PASSWORD)"
SMTP_HOST="$(env_get SMTP_HOST)"
SMTP_PORT="$(env_get SMTP_PORT)"
SMTP_USER="$(env_get SMTP_USER)"
SMTP_PASS="$(env_get SMTP_PASS)"
MAIL_FROM="$(env_get MAIL_FROM)"

ask_smtp() {
  echo
  echo "Mailversand (für Bestätigungs-Mails und «Passwort vergessen»)."
  echo "Leer lassen = später einrichten; bis dahin schaltest du neue Konten im Admin-Bereich von Hand frei."
  SMTP_HOST="$(ask "SMTP-Server (z.B. mail.infomaniak.com)" "$SMTP_HOST")"
  [ -n "$SMTP_HOST" ] || return 0
  SMTP_PORT="$(ask "SMTP-Port" "${SMTP_PORT:-587}")"
  SMTP_USER="$(ask "SMTP-Benutzer (die ganze Mail-Adresse)" "$SMTP_USER")"
  local pw
  echo "SMTP-Passwort: Es wird angezeigt, damit du prüfen kannst, ob es stimmt (keinen Screenshot davon verschicken)."
  pw="$(ask "SMTP-Passwort${SMTP_PASS:+ (Enter = bisheriges behalten)}")"
  if [ -n "$pw" ]; then SMTP_PASS="$pw"; fi
  # Absender muss zur Adresse passen, mit der man sich anmeldet
  case "$MAIL_FROM" in *"<$SMTP_USER>"*|"$SMTP_USER") ;; *) MAIL_FROM="Jesus First Camp <$SMTP_USER>" ;; esac
  MAIL_FROM="$(ask "Absender" "$MAIL_FROM")"
}

ask_settings() {
  echo "Die Domain muss schon per DNS (A-Record) auf diesen Server zeigen, sonst klappt HTTPS nicht."
  DOMAIN="$(ask "Domain der App (z.B. app.jfc-app.ch, ohne https://)" "$DOMAIN")"
  DOMAIN="${DOMAIN#https://}"; DOMAIN="${DOMAIN#http://}"; DOMAIN="${DOMAIN%%/*}"
  [ -n "$DOMAIN" ] || { echo "Ohne Domain geht es nicht."; exit 1; }
  echo
  echo "Admin-Passwort (Login «admin»): Es wird angezeigt, damit du prüfen kannst, ob es stimmt."
  local pw
  if [ -n "$ADMIN_PASSWORD" ]; then
    pw="$(ask "Admin-Passwort (Enter = bisheriges behalten)")"
  else
    pw="$(ask "Admin-Passwort (leer lassen = zufällig erzeugen)")"
  fi
  if [ -n "$pw" ]; then
    ADMIN_PASSWORD="$pw"
  elif [ -z "$ADMIN_PASSWORD" ]; then
    ADMIN_PASSWORD="$(openssl rand -base64 18 | tr -d '/+=' | cut -c1-16)"
    echo "Erzeugtes Admin-Passwort: $ADMIN_PASSWORD   ← jetzt notieren!"
  fi
  ask_smtp
}

write_env() {
  local keep=""
  # Eigene Zusatz-Einstellungen (z.B. REGISTRATION_CODE) behalten
  [ -f .env ] && keep="$(grep -vE '^(DOMAIN|APP_URL|ADMIN_PASSWORD|SMTP_HOST|SMTP_PORT|SMTP_USER|SMTP_PASS|MAIL_FROM)=|^# SMTP_HOST=' .env || true)"
  umask 077
  {
    echo "DOMAIN=$(quote "$DOMAIN")"
    echo "APP_URL=$(quote "https://$DOMAIN")"
    echo "ADMIN_PASSWORD=$(quote "$ADMIN_PASSWORD")"
    if [ -n "$SMTP_HOST" ]; then
      echo "SMTP_HOST=$(quote "$SMTP_HOST")"
      echo "SMTP_PORT=$(quote "$SMTP_PORT")"
      echo "SMTP_USER=$(quote "$SMTP_USER")"
      echo "SMTP_PASS=$(quote "$SMTP_PASS")"
      echo "MAIL_FROM=$(quote "$MAIL_FROM")"
    else
      echo "# SMTP_HOST= (noch nicht eingerichtet)"
    fi
    if [ -n "$keep" ]; then printf '%s\n' "$keep"; fi
  } > .env.new
  mv .env.new .env
  echo "Gespeichert in $DIR/.env (nur für root lesbar)."
}

wait_app() {
  for _ in $(seq 1 30); do
    docker compose exec -T app true > /dev/null 2>&1 && return 0
    sleep 1
  done
  echo "Die App startet nicht – Logs: cd $DIR && sudo docker compose logs app --tail 50"
  return 1
}

# Meldet sich mit den Einstellungen der laufenden App beim Mailserver an (schickt keine Mail)
check_mail() {
  docker compose exec -T app node --input-type=module -e '
    const { checkMail } = await import("/app/server/mail.js");
    const r = await checkMail({ force: true });
    if (r.ok) { console.log(`✔ Mailversand klappt (angemeldet als ${r.user}).`); process.exit(0); }
    console.log(`✘ ${r.configured ? r.error : "Mailversand ist nicht eingerichtet."}`);
    process.exit(1);'
}

CHANGED=0
if [ ! -f .env ] || [ "$MODE" = "einstellungen" ]; then
  bold "Einstellungen"
  ask_settings
  write_env
  CHANGED=1
fi

bold "Baue und starte die App (das dauert beim ersten Mal ein paar Minuten) …"
docker compose up -d --build
# Neue Einstellungen sicher übernehmen
if [ "$CHANGED" = 1 ]; then docker compose up -d --force-recreate app; fi
wait_app

if [ -n "$SMTP_HOST" ]; then
  bold "Prüfe den Mailversand …"
  until check_mail; do
    answer="$(ask "Mail-Zugang nochmals eingeben? (j/n)" "j")"
    [ "$answer" = "j" ] || { echo "Mail später einrichten: sudo bash $DIR/install.sh einstellungen"; break; }
    ask_smtp
    write_env
    docker compose up -d --force-recreate app
    wait_app
  done
fi

bold "Fertig! 🎉"
echo "App:          https://$DOMAIN"
echo "Admin-Login:  admin  (Passwort wie oben eingegeben)"
echo
echo "Logs ansehen:            cd $DIR && sudo docker compose logs -f app"
echo "Update:                  sudo bash $DIR/install.sh"
echo "Einstellungen ändern:    sudo bash $DIR/install.sh einstellungen"
