FROM ghcr.io/imputnet/cobalt:11

USER root
COPY patch-cobalt.cjs /app/patch-cobalt.cjs
RUN node /app/patch-cobalt.cjs /app/src/processing/services/instagram.js \
    && node --check /app/src/processing/services/instagram.js
COPY entrypoint.sh /app/entrypoint.sh
RUN chmod +x /app/entrypoint.sh
USER node

EXPOSE 7860
CMD ["/bin/sh", "/app/entrypoint.sh"]
