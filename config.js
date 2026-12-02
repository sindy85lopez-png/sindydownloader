// Configuración predeterminada de la API de Cobalt.
// Si despliegas tu propia instancia (por ejemplo en Hugging Face Spaces o Docker),
// puedes completar `apiUrl` (y opcionalmente `apiKey`) aquí para que funcione
// directamente en todos los dispositivos sin configurar nada en el navegador.
window.COBALT_DEFAULT_CONFIG = {
  apiUrl: "",
  apiKey: "",
  videoQuality: "1080",
  downloadMode: "auto",
  alwaysProxy: false
};
