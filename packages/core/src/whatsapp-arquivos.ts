/**
 * Arquivos enviados pelo WhatsApp (09/12/2026): como no WhatsApp, qualquer arquivo sai — foto, vídeo
 * e áudio nos formatos que o WhatsApp mostra no balão; todo o resto (ZIP, RAR, 7z, DWG, APK, HEIC,
 * MOV, WAV…) como documento, com o nome do arquivo. Antes, uma lista fechada recusava o que não fosse
 * foto, PDF, Office, áudio ou vídeo — e o ZIP do Windows, que o navegador manda como
 * `application/x-zip-compressed`, ficava de fora.
 *
 * Regra pura, a mesma no navegador (o balão pendente) e no servidor (o envio).
 */

export type ComoSaiNoWhatsApp = "imagem" | "video" | "audio" | "documento";

/** O tipo genérico, quando o navegador não sabe (extensão desconhecida). */
export const TIPO_GENERICO = "application/octet-stream";

/**
 * Formato aceito no registro do envio (CHECK de `whatsapp_outbox.file_mime`, 0030) e na ponte de
 * ações: tipo só com letras, subtipo com letras, números e `.+-`.
 */
const FORMATO = /^[a-z]+\/[a-z0-9.+-]{1,100}$/;

/** Nomes antigos ou do Windows para o mesmo tipo. */
const SINONIMOS: Record<string, string> = {
  "application/x-zip-compressed": "application/zip",
  "application/x-zip": "application/zip",
  "application/zip-compressed": "application/zip",
  "application/x-rar-compressed": "application/vnd.rar",
  "application/x-rar": "application/vnd.rar",
  "image/jpg": "image/jpeg",
  "image/pjpeg": "image/jpeg",
  "audio/mp3": "audio/mpeg",
  "audio/x-mp3": "audio/mpeg",
  "audio/x-mpeg": "audio/mpeg",
  "audio/m4a": "audio/mp4",
  "audio/x-m4a": "audio/mp4",
  "audio/x-aac": "audio/aac",
  "audio/x-wav": "audio/wav",
  "audio/wave": "audio/wav",
  "audio/vnd.wave": "audio/wav",
};

/** Pela extensão, quando o navegador não diz o tipo (Windows sem o programa instalado, por exemplo). */
const POR_EXTENSAO: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
  heif: "image/heif",
  bmp: "image/bmp",
  tif: "image/tiff",
  tiff: "image/tiff",
  svg: "image/svg+xml",
  mp4: "video/mp4",
  m4v: "video/mp4",
  "3gp": "video/3gpp",
  mov: "video/quicktime",
  avi: "video/x-msvideo",
  mkv: "video/x-matroska",
  webm: "video/webm",
  wmv: "video/x-ms-wmv",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  ogg: "audio/ogg",
  opus: "audio/ogg",
  amr: "audio/amr",
  wav: "audio/wav",
  flac: "audio/flac",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xlsm: "application/vnd.ms-excel.sheet.macroenabled.12",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
  odp: "application/vnd.oasis.opendocument.presentation",
  rtf: "application/rtf",
  txt: "text/plain",
  csv: "text/csv",
  xml: "application/xml",
  json: "application/json",
  zip: "application/zip",
  rar: "application/vnd.rar",
  "7z": "application/x-7z-compressed",
  gz: "application/gzip",
  tgz: "application/gzip",
  tar: "application/x-tar",
  apk: "application/vnd.android.package-archive",
  dwg: "image/vnd.dwg",
  dxf: "image/vnd.dxf",
  kml: "application/vnd.google-earth.kml+xml",
  kmz: "application/vnd.google-earth.kmz",
  eml: "message/rfc822",
  msg: "application/vnd.ms-outlook",
  vcf: "text/vcard",
  ics: "text/calendar",
};

const extensao = (nome: string) => /\.([a-z0-9]{1,10})$/i.exec(nome.trim())?.[1]?.toLowerCase() ?? null;

/**
 * O tipo do arquivo como vai para o WhatsApp: o que o navegador disse, sem parâmetros
 * (`audio/webm;codecs=opus`), em minúsculas e com o nome de sempre (`x-zip-compressed` → `zip`);
 * sem tipo, genérico ou fora do formato, pela extensão do nome; sem extensão conhecida, o genérico.
 */
export function mimetypeDoArquivo(tipo: string | null | undefined, nome: string): string {
  const limpo = (tipo ?? "").split(";")[0]!.trim().toLowerCase();
  const certo = SINONIMOS[limpo] ?? limpo;
  if (FORMATO.test(certo) && certo !== TIPO_GENERICO) return certo;
  const pelaExtensao = POR_EXTENSAO[extensao(nome) ?? ""];
  return pelaExtensao ?? TIPO_GENERICO;
}

/**
 * Como o arquivo aparece do outro lado: foto (JPEG, PNG, WebP), vídeo (MP4, 3GP) e áudio (MP3, OGG,
 * M4A, AAC, AMR) no balão, como no WhatsApp; o resto como documento — GIF, HEIC e MOV também, porque
 * o WhatsApp só mostra no balão o que o celular converte antes de mandar, e o Omni manda como veio.
 */
export function comoSaiNoWhatsApp(mimetype: string): ComoSaiNoWhatsApp {
  if (/^image\/(jpeg|png|webp)$/.test(mimetype)) return "imagem";
  if (/^video\/(mp4|3gpp)$/.test(mimetype)) return "video";
  if (/^audio\/(mpeg|ogg|mp4|aac|amr)$/.test(mimetype)) return "audio";
  return "documento";
}

/**
 * Áudio que precisa sair como mensagem de voz (28/12/2026). No envio de arquivo, a Evolution ignora o
 * tipo informado e o refaz pela extensão: a voz encaminhada (OGG) saía como `audio/ogg`, sem o
 * `codecs=opus` que o WhatsApp exige, e o AAC como `audio/x-aac` ou `false`. O caminho da voz converte
 * para Opus e manda o tipo certo. MP3, M4A e AMR saem certos como arquivo de áudio.
 */
export const saiComoVoz = (mimetype: string): boolean => /^audio\/(ogg|aac)$/.test(mimetype);
