require("dotenv").config();
const express = require("express");
const helmet = require("helmet");
const multer = require("multer");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || "cambia-este-token";
const SITE_URL = (
  process.env.SITE_URL || "https://tu-servicio.onrender.com"
).replace(/\/+$/, "");

// Evita ETags obsoletos en respuestas dinámicas/PDF
app.set("etag", false);

// Atributos de búsqueda / metadatos del documento (configurables por entorno en Render)
const DOC_META = {
  correlativo: process.env.DOC_CORRELATIVO || "45691",
  oportunidad: process.env.DOC_OPORTUNIDAD || "1-S09SMZN",
  cliente: process.env.DOC_CLIENTE || "WESTERLY WIND S.A.",
  registro: process.env.DOC_REGISTRO || "90457",
  folio: process.env.DOC_FOLIO || "132",
  libro: process.env.DOC_LIBRO || "184",
  tarjeta: process.env.DOC_TARJETA || "4966646522147382",
};

const PUBLIC_DIR = path.join(__dirname, "public");
const STORAGE_DIR = path.join(__dirname, "storage");

const ACTIVE_PDF = path.join(STORAGE_DIR, "documento.pdf");
const FALLBACK_PDF_NAME = "ilide.info-finiquito-WESTERLY.pdf";
const FALLBACK_PDF = path.join(PUBLIC_DIR, FALLBACK_PDF_NAME);

fs.mkdirSync(STORAGE_DIR, { recursive: true });
fs.mkdirSync(PUBLIC_DIR, { recursive: true });

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);

function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&")
    .replace(/</g, "<")
    .replace(/>/g, ">")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "'");
}

function buildSearchSummary() {
  return (
    `Correlativo Finiquito: ${DOC_META.correlativo} ` +
    `No. Oportunidad: ${DOC_META.oportunidad} ` +
    `Cliente: ${DOC_META.cliente}, ` +
    `No. REGISTRO: ${DOC_META.registro} ` +
    `FOLIO:${DOC_META.folio} ` +
    `LIBRO:${DOC_META.libro} ` +
    `No. Tarjeta Préstamo: ${DOC_META.tarjeta}`
  );
}

function getActivePdf() {
  if (fs.existsSync(ACTIVE_PDF)) {
    return {
      source: "storage",
      filePath: ACTIVE_PDF,
      downloadName: "documento.pdf",
    };
  }
  if (fs.existsSync(FALLBACK_PDF)) {
    return {
      source: "public",
      filePath: FALLBACK_PDF,
      downloadName: FALLBACK_PDF_NAME,
    };
  }
  return null;
}

function isSearchBot(userAgent = "") {
  return /googlebot|bingbot|yandex|duckduckbot|baiduspider|slurp/i.test(userAgent);
}

function sendPdf(req, res) {
  const pdf = getActivePdf();
  if (!pdf) {
    return res.status(404).send("Aún no se ha subido ningún PDF.");
  }

  const stat = fs.statSync(pdf.filePath);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="${pdf.downloadName}"`);
  res.setHeader("Content-Length", stat.size);
  res.setHeader("Last-Modified", stat.mtime.toUTCString());
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");

  if (req.method === "HEAD") {
    return res.status(200).end();
  }

  fs.createReadStream(pdf.filePath).pipe(res);
}

// Endpoint para cron-job.org (mantener vivo sin sobrecargar el PDF)
app.all("/health", (req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return res.status(405).json({ error: "Método no permitido" });
  }
  if (req.method === "HEAD") {
    return res.status(200).end();
  }
  res.status(200).json({ status: "ok", timestamp: new Date().toISOString() });
});

// robots.txt y sitemap.xml básicos para buscadores
app.get("/robots.txt", (req, res) => {
  res.type("text/plain").send(`User-agent: *\nAllow: /\nSitemap: ${SITE_URL}/sitemap.xml\n`);
});

app.get("/sitemap.xml", (req, res) => {
  res.type("application/xml").send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${SITE_URL}/</loc></url>
  <url><loc>${SITE_URL}/pdf</loc></url>
</urlset>`);
});

// Ruta principal: PDF directo para usuarios, HTML enriquecido con datos para bots
app.all("/", (req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return res.status(405).send("Método no permitido");
  }

  const ua = req.get("user-agent") || "";
  if (req.method === "GET" && isSearchBot(ua)) {
    const summary = buildSearchSummary();
    const safeSummary = escapeHtml(summary);
    const safeUrl = escapeHtml(`${SITE_URL}/`);
    const safeCliente = escapeHtml(DOC_META.cliente);
    const safeCorrelativo = escapeHtml(DOC_META.correlativo);

    const jsonLd = {
      "@context": "https://schema.org",
      "@type": "DigitalDocument",
      name: `Finiquito ${DOC_META.correlativo} - ${DOC_META.cliente}`,
      description: summary,
      identifier: DOC_META.correlativo,
      url: `${SITE_URL}/pdf`,
      encodingFormat: "application/pdf",
    };

    return res.status(200).send(`<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="robots" content="index,follow" />
  <link rel="canonical" href="${safeUrl}" />
  <title>Finiquito ${safeCorrelativo} - ${safeCliente}</title>
  <meta name="description" content="${safeSummary}" />
  <meta property="og:title" content="Finiquito ${safeCorrelativo} - ${safeCliente}" />
  <meta property="og:description" content="${safeSummary}" />
  <meta property="og:type" content="website" />
  <meta property="og:url" content="${safeUrl}" />
  <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
</head>
<body>
  <main>
    <h1>Finiquito ${safeCorrelativo} - ${safeCliente}</h1>
    <p>${safeSummary}</p>
    <ul>
      <li>Correlativo Finiquito: ${escapeHtml(DOC_META.correlativo)}</li>
      <li>No. Oportunidad: ${escapeHtml(DOC_META.oportunidad)}</li>
      <li>Cliente: ${safeCliente}</li>
      <li>No. REGISTRO: ${escapeHtml(DOC_META.registro)}</li>
      <li>FOLIO: ${escapeHtml(DOC_META.folio)}</li>
      <li>LIBRO: ${escapeHtml(DOC_META.libro)}</li>
      <li>No. Tarjeta Préstamo: ${escapeHtml(DOC_META.tarjeta)}</li>
    </ul>
    <a href="${escapeHtml(`${SITE_URL}/pdf`)}">Ver documento PDF</a>
  </main>
</body>
</html>`);
  }

  return sendPdf(req, res);
});

// Ruta explícita para abrir/embeber el PDF
app.all("/pdf", (req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return res.status(405).send("Método no permitido");
  }
  return sendPdf(req, res);
});

// Diagnóstico protegido: confirma qué PDF está activo y su peso/fecha
app.get("/admin/pdf-info", (req, res) => {
  const auth = req.get("authorization") || "";
  if (auth !== `Bearer ${ADMIN_TOKEN}`) {
    return res.status(401).json({ error: "No autorizado" });
  }

  const pdf = getActivePdf();
  if (!pdf) {
    return res.status(404).json({ error: "No hay PDF disponible." });
  }

  const stat = fs.statSync(pdf.filePath);
  return res.json({
    source: pdf.source,
    fileName: pdf.downloadName,
    bytes: stat.size,
    modifiedAt: stat.mtime.toISOString(),
  });
});

// Subida / reemplazo del PDF protegido por token
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 }, // 20 MB
  fileFilter: (req, file, cb) => {
    const isPdfMime = file.mimetype === "application/pdf";
    const isPdfExt = path.extname(file.originalname || "").toLowerCase() === ".pdf";
    if (isPdfMime || isPdfExt) return cb(null, true);
    cb(new Error("Solo se permiten archivos PDF."));
  },
});

app.post(
  "/admin/upload",
  (req, res, next) => {
    const auth = req.get("authorization") || "";
    if (auth !== `Bearer ${ADMIN_TOKEN}`) {
      return res.status(401).json({ error: "No autorizado" });
    }
    next();
  },
  upload.single("pdf"),
  (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: "Debes enviar el archivo en el campo 'pdf'." });
    }
    fs.writeFileSync(ACTIVE_PDF, req.file.buffer);
    return res.json({
      ok: true,
      message: "PDF actualizado correctamente.",
      bytes: req.file.size,
    });
  }
);

app.use((err, req, res, next) => {
  if (err && err.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ error: "El PDF supera el límite de 20 MB." });
  }
  res.status(400).json({ error: err.message || "Error en la solicitud." });
});

app.listen(PORT, () => {
  console.log(`Servidor escuchando en puerto ${PORT}`);
});