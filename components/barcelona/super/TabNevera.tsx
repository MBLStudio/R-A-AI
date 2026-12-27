"use client";

import { useState, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { BCN } from "@/lib/barcelona/types";
import { sumarDias, fechaCorta } from "@/lib/barcelona/trabajo";
import { subirFoto } from "@/lib/upload";
import {
  SECCIONES, LISTA_SECCIONES, UBICACIONES, anadirANevera, sacarDeNevera, actualizarNevera, fusionarNevera,
  pedirACocina, avisoAlergia, mismoProducto,
  type ItemNevera, type RecetaNueva, type ProductoInventario, type Ubicacion,
} from "@/lib/barcelona/super";
import { Vacio, Hoja, Boton, estiloInput } from "../Shell";
import { Portada, Nutri, BotonIA, Pensando, Aviso, Etiqueta, VERDE } from "./Comun";

/* ═══════════════════════════════════════════════════════════
   La nevera y la despensa: lo que hay en casa. Se llena sola al
   dar una compra por hecha, y de aquí salen las ideas de
   "¿qué cocino con esto?".
   ═══════════════════════════════════════════════════════════ */

function caducidad(caduca: string | null, hoy: string): { texto: string; color: string } | null {
  if (!caduca) return null;
  if (caduca < hoy) return { texto: "caducado", color: BCN.teja };
  if (caduca === hoy) return { texto: "caduca hoy", color: BCN.teja };
  if (caduca === sumarDias(hoy, 1)) return { texto: "caduca mañana", color: BCN.sol };
  if (caduca <= sumarDias(hoy, 3)) return { texto: `caduca el ${fechaCorta(caduca)}`, color: BCN.sol };
  return { texto: `hasta el ${fechaCorta(caduca)}`, color: BCN.humo };
}

export function TabNevera({ hoy, quien, nevera, onCambio, abrirPrevia }: {
  hoy: string;
  quien: string;
  nevera: ItemNevera[];
  onCambio: () => void;
  abrirPrevia: (r: RecetaNueva) => void;
}) {
  const [texto, setTexto] = useState("");
  const [caduca, setCaduca] = useState("");
  const [deseo, setDeseo] = useState("");
  const [pensando, setPensando] = useState(false);
  const [ideas, setIdeas] = useState<RecetaNueva[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fechando, setFechando] = useState<string | null>(null);
  const [fotografiando, setFotografiando] = useState(false);

  const anadir = async () => {
    const productos = texto.split(/[,\n]/).map((t) => t.trim()).filter(Boolean)
      .map((nombre) => ({ nombre, caduca: caduca || null }));
    if (!productos.length) return;
    setTexto("");
    setCaduca("");
    await anadirANevera(productos);
    onCambio();
  };

  const sacar = async (id: string) => {
    await sacarDeNevera([id]);
    onCambio();
  };

  const ponerFecha = async (id: string, fecha: string) => {
    setFechando(null);
    await actualizarNevera(id, { caduca: fecha || null });
    onCambio();
  };

  const queCocino = async () => {
    setPensando(true);
    setError(null);
    setIdeas(null);
    const res = await pedirACocina({ accion: "nevera", deseo }, quien);
    setPensando(false);
    if (!res.ok) return setError(res.error);
    setIdeas(res.recetas ?? []);
  };

  const prontoCaducan = nevera.filter((i) => i.caduca && i.caduca <= sumarDias(hoy, 2)).length;
  const porSeccion = LISTA_SECCIONES
    .map((s) => ({ seccion: s, items: nevera.filter((i) => i.seccion === s).sort((a, b) => (a.caduca ?? "9").localeCompare(b.caduca ?? "9")) }))
    .filter((g) => g.items.length);

  return (
    <div>
      {/* ¿Qué cocino? */}
      <div style={{
        borderRadius: 20, padding: "16px 16px 14px", marginBottom: 18,
        background: `linear-gradient(140deg, ${VERDE}18 0%, ${BCN.mar}12 100%)`, border: `1px solid ${VERDE}33`,
      }}>
        <p style={{ fontFamily: "Georgia, serif", fontSize: 19, color: BCN.tinta, margin: 0 }}>¿Qué cocino con lo que hay?</p>
        <p style={{ fontSize: 13, color: BCN.humo, margin: "4px 0 12px" }}>
          {nevera.length ? `Con lo que tenéis${prontoCaducan ? `, empezando por lo que caduca (${prontoCaducan})` : ""}.` : "Apuntad abajo lo que tenéis, o decid qué os apetece."}
        </p>
        <input value={deseo} onChange={(e) => setDeseo(e.target.value)} placeholder="Me apetece… (opcional)"
          style={{ ...estiloInput, marginBottom: 10, background: "rgba(255,255,255,0.85)" }} />
        {pensando ? <Pensando texto="Abriendo la nevera" /> : <BotonIA onClick={queCocino} disabled={!nevera.length && !deseo.trim()}>Dame 3 ideas</BotonIA>}
        {error && <div style={{ marginTop: 10 }}><Aviso>{error}</Aviso></div>}

        <AnimatePresence>
          {ideas && ideas.length > 0 && (
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 12 }}>
              {ideas.map((r, i) => (
                <motion.button key={`${r.nombre}-${i}`} whileTap={{ scale: 0.98 }} onClick={() => abrirPrevia(r)}
                  initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.08 }}
                  style={{
                    display: "flex", gap: 11, alignItems: "center", padding: 9, borderRadius: 14, border: `1px solid ${BCN.arenaOsc}`,
                    background: "white", cursor: "pointer", textAlign: "left",
                  }}>
                  <div style={{ width: 58 }}><Portada receta={r} alto={58} radio={11} emoji={28} /></div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p style={{ fontSize: 14.5, fontWeight: 700, color: BCN.tinta, margin: 0 }}>{r.nombre}</p>
                    <p style={{ fontSize: 12, color: BCN.humo, margin: "2px 0 0" }}>
                      {r.tiempo_min ? `⏱ ${r.tiempo_min}′ · ` : ""}<Nutri r={r} />
                    </p>
                    {avisoAlergia(r) && <p style={{ fontSize: 11.5, color: BCN.teja, fontWeight: 700, margin: "2px 0 0" }}>⚠️ Lleva nueces</p>}
                  </div>
                  <span style={{ color: BCN.arenaOsc, fontSize: 18 }}>›</span>
                </motion.button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Por fotos */}
      <motion.button whileTap={{ scale: 0.98 }} onClick={() => setFotografiando(true)}
        style={{
          width: "100%", display: "flex", alignItems: "center", gap: 12, padding: "13px 14px", marginBottom: 14,
          borderRadius: 14, border: `1.5px solid ${VERDE}55`, background: "white", cursor: "pointer", textAlign: "left",
        }}>
        <span style={{ fontSize: 22 }}>📸</span>
        <span style={{ flex: 1 }}>
          <span style={{ display: "block", fontSize: 14.5, fontWeight: 700, color: BCN.tinta }}>Actualizar con fotos</span>
          <span style={{ display: "block", fontSize: 12.5, color: BCN.humo }}>Nevera, congelador y despensa: la IA lo apunta</span>
        </span>
        <span style={{ color: BCN.arenaOsc, fontSize: 18 }}>›</span>
      </motion.button>

      {/* Apuntar */}
      <form onSubmit={(e) => { e.preventDefault(); anadir(); }} style={{ display: "flex", gap: 8, marginBottom: 6 }}>
        <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Añadir: pollo, espinacas…" style={{ ...estiloInput, flex: 1 }} />
        <button type="submit" disabled={!texto.trim()}
          style={{ width: 46, borderRadius: 12, border: "none", flexShrink: 0, fontSize: 22, cursor: "pointer", background: texto.trim() ? VERDE : BCN.arenaOsc, color: "white" }}>
          +
        </button>
      </form>
      <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: BCN.humo, margin: "0 0 16px 3px" }}>
        Caduca (opcional):
        <input type="date" value={caduca} min={hoy} onChange={(e) => setCaduca(e.target.value)}
          style={{ ...estiloInput, width: "auto", padding: "6px 8px", fontSize: 13 }} />
      </label>

      {nevera.length === 0 ? (
        <Vacio icon="🥬" titulo="La nevera está vacía"
          texto="Se llena sola cuando dais una compra por hecha. También podéis apuntar aquí lo que tengáis." />
      ) : (
        porSeccion.map((g) => (
          <section key={g.seccion} style={{ marginBottom: 14 }}>
            <Etiqueta>{SECCIONES[g.seccion].icon} {SECCIONES[g.seccion].label}</Etiqueta>
            <div style={{ background: "white", borderRadius: 14, border: `1px solid ${BCN.arenaOsc}`, overflow: "hidden" }}>
              {g.items.map((i, n) => {
                const c = caducidad(i.caduca, hoy);
                return (
                  <div key={i.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 6px 10px 13px", borderBottom: n === g.items.length - 1 ? "none" : `1px solid ${BCN.arena}` }}>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: "block", fontSize: 14.5, color: BCN.tinta }}>
                        {i.nombre}{i.ubicacion === "congelador" ? " ❄️" : ""}
                      </span>
                      {(i.cantidad || c) && (
                        <span style={{ display: "block", fontSize: 12, color: c?.color ?? BCN.humo, fontWeight: c && c.color !== BCN.humo ? 700 : 400 }}>
                          {[i.cantidad, c && `${i.caduca_estimada ? "≈ " : ""}${c.texto}`].filter(Boolean).join(" · ")}
                        </span>
                      )}
                    </span>
                    {fechando === i.id ? (
                      <input type="date" autoFocus defaultValue={i.caduca ?? ""} onBlur={() => setFechando(null)}
                        onChange={(e) => ponerFecha(i.id, e.target.value)}
                        style={{ ...estiloInput, width: "auto", padding: "5px 6px", fontSize: 12.5 }} />
                    ) : (
                      <button onClick={() => setFechando(i.id)} aria-label="Fecha de caducidad"
                        style={{ background: "none", border: "none", fontSize: 15, cursor: "pointer", padding: 6 }}>📅</button>
                    )}
                    <button onClick={() => sacar(i.id)} aria-label="Ya no queda"
                      style={{ background: "none", border: "none", fontSize: 12.5, color: BCN.humo, cursor: "pointer", padding: 6 }}>
                      Gastado
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        ))
      )}

      <HojaInventario abierta={fotografiando} nevera={nevera} quien={quien}
        onCerrar={() => setFotografiando(false)}
        onGuardado={() => { setFotografiando(false); onCambio(); }} />
    </div>
  );
}

/* ─── La nevera por fotos ──────────────────────────────────── */

type PasoFotos = "fotos" | "leyendo" | "revisar" | "guardando";
type Revisable = ProductoInventario & { k: number };

/**
 * Fotos → la IA apunta lo que ve → lo revisáis (cambiar, quitar) →
 * se fusiona con lo que ya había, sin duplicar. Lo que estaba y no
 * sale en las fotos se enseña aparte: lo quitáis vosotros si ya no está.
 */
function HojaInventario({ abierta, nevera, quien, onCerrar, onGuardado }: {
  abierta: boolean;
  nevera: ItemNevera[];
  quien: string;
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  const [paso, setPaso] = useState<PasoFotos>("fotos");
  const [fotos, setFotos] = useState<{ file: File; vista: string }[]>([]);
  const [productos, setProductos] = useState<Revisable[]>([]);
  const [quitar, setQuitar] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const entrada = useRef<HTMLInputElement>(null);

  const cerrar = () => {
    if (paso === "leyendo" || paso === "guardando") return;
    fotos.forEach((f) => URL.revokeObjectURL(f.vista));
    setFotos([]);
    setProductos([]);
    setQuitar(new Set());
    setError(null);
    setPaso("fotos");
    onCerrar();
  };

  const elegir = (lista: FileList | null) => {
    if (!lista) return;
    const nuevas = [...lista].filter((f) => f.type.startsWith("image/")).map((file) => ({ file, vista: URL.createObjectURL(file) }));
    setFotos((prev) => [...prev, ...nuevas].slice(0, 6));
    if (entrada.current) entrada.current.value = "";
  };

  const leer = async () => {
    setError(null);
    setPaso("leyendo");
    const subidas = await Promise.all(fotos.map((f) => subirFoto(f.file, "nevera")));
    const urls = subidas.map((s) => s.url).filter((u): u is string => !!u);
    if (!urls.length) {
      setPaso("fotos");
      return setError(subidas[0]?.error ?? "No se han podido subir las fotos.");
    }
    const res = await pedirACocina({ accion: "inventario", fotos: urls }, quien);
    if (!res.ok || !res.inventario?.length) {
      setPaso("fotos");
      return setError(res.ok ? "No ha salido nada. Prueba otra vez." : res.error);
    }
    setProductos(res.inventario.map((p, k) => ({ ...p, k })));
    setPaso("revisar");
  };

  const cambiar = (k: number, cambios: Partial<ProductoInventario>) =>
    setProductos((prev) => prev.map((p) => (p.k === k ? { ...p, ...cambios } : p)));

  // Lo que estaba apuntado en los sitios que se han fotografiado y no ha salido
  const sitios = new Set(productos.map((p) => p.ubicacion));
  const noSalen = nevera.filter((i) => sitios.has(i.ubicacion ?? "nevera") && !productos.some((p) => mismoProducto(p.nombre, i.nombre)));

  const guardar = async () => {
    setPaso("guardando");
    setError(null);
    const ok = await fusionarNevera(productos, nevera) && await sacarDeNevera([...quitar]);
    if (!ok) {
      setPaso("revisar");
      return setError("No se ha podido guardar todo. Prueba otra vez.");
    }
    fotos.forEach((f) => URL.revokeObjectURL(f.vista));
    setFotos([]);
    setProductos([]);
    setQuitar(new Set());
    setPaso("fotos");
    onGuardado();
  };

  return (
    <Hoja abierta={abierta} onCerrar={cerrar} titulo={paso === "revisar" ? "Esto es lo que veo" : "La nevera por fotos"}>
      {paso === "leyendo" && <Pensando texto={`Mirando ${fotos.length === 1 ? "la foto" : `las ${fotos.length} fotos`}`} />}
      {paso === "guardando" && <Pensando texto="Guardando la nevera" />}

      {paso === "fotos" && (
        <>
          <p style={{ fontSize: 14, color: BCN.tinta, margin: "0 0 14px", lineHeight: 1.5 }}>
            Haz fotos de la nevera, el congelador y la despensa (hasta 6), con la puerta bien abierta y buena luz.
          </p>
          <input ref={entrada} type="file" accept="image/*" multiple onChange={(e) => elegir(e.target.files)} style={{ display: "none" }} />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, marginBottom: 14 }}>
            {fotos.map((f, i) => (
              <div key={f.vista} style={{ position: "relative", aspectRatio: "1", borderRadius: 12, overflow: "hidden", background: BCN.arena }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={f.vista} alt={`Foto ${i + 1}`} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                <button onClick={() => { URL.revokeObjectURL(f.vista); setFotos((prev) => prev.filter((x) => x !== f)); }} aria-label="Quitar foto"
                  style={{ position: "absolute", top: 4, right: 4, width: 26, height: 26, borderRadius: "50%", border: "none", background: "rgba(0,0,0,0.55)", color: "white", fontSize: 13, cursor: "pointer" }}>
                  ✕
                </button>
              </div>
            ))}
            {fotos.length < 6 && (
              <button onClick={() => entrada.current?.click()}
                style={{ aspectRatio: "1", borderRadius: 12, border: `1.5px dashed ${BCN.arenaOsc}`, background: "white", cursor: "pointer", fontSize: 13, color: BCN.humo }}>
                <span style={{ display: "block", fontSize: 24 }}>＋</span>
                {fotos.length ? "Otra" : "Añadir"}
              </button>
            )}
          </div>
          {error && <div style={{ marginBottom: 10 }}><Aviso>{error}</Aviso></div>}
          <BotonIA onClick={leer} disabled={!fotos.length}>
            Leer {fotos.length > 1 ? `las ${fotos.length} fotos` : "la foto"}
          </BotonIA>
        </>
      )}

      {paso === "revisar" && (
        <>
          <p style={{ fontSize: 13, color: BCN.humo, margin: "-8px 0 14px", lineHeight: 1.45 }}>
            Corrige lo que haga falta y quita lo que sobre. ≈ es una fecha estimada (un fresco sin etiqueta).
          </p>
          {error && <div style={{ marginBottom: 10 }}><Aviso>{error}</Aviso></div>}

          {(Object.keys(UBICACIONES) as Ubicacion[]).filter((u) => productos.some((p) => p.ubicacion === u)).map((u) => (
            <section key={u} style={{ marginBottom: 14 }}>
              <Etiqueta>{UBICACIONES[u].icon} {UBICACIONES[u].label}</Etiqueta>
              <div style={{ background: "white", borderRadius: 14, border: `1px solid ${BCN.arenaOsc}`, overflow: "hidden" }}>
                {productos.filter((p) => p.ubicacion === u).map((p, n, lista) => (
                  <div key={p.k} style={{ padding: "10px 8px 10px 12px", borderBottom: n === lista.length - 1 ? "none" : `1px solid ${BCN.arena}` }}>
                    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <input value={p.nombre} onChange={(e) => cambiar(p.k, { nombre: e.target.value })} aria-label="Producto"
                        style={{ ...estiloInput, flex: 1, padding: "8px 10px", fontSize: 14.5, fontWeight: 600 }} />
                      <button onClick={() => setProductos((prev) => prev.filter((x) => x.k !== p.k))} aria-label="Quitar"
                        style={{ width: 32, height: 32, flexShrink: 0, borderRadius: "50%", border: `1px solid ${BCN.arenaOsc}`, background: "white", color: BCN.humo, cursor: "pointer" }}>
                        ✕
                      </button>
                    </div>
                    <div style={{ display: "flex", gap: 6, marginTop: 6, alignItems: "center" }}>
                      <input value={p.cantidad ?? ""} onChange={(e) => cambiar(p.k, { cantidad: e.target.value || null })} placeholder="Cantidad" aria-label="Cantidad"
                        style={{ ...estiloInput, flex: 1, minWidth: 0, padding: "6px 8px", fontSize: 13 }} />
                      <span style={{ fontSize: 13, color: BCN.sol, fontWeight: 700, width: 12, textAlign: "center" }}>{p.caduca_estimada ? "≈" : ""}</span>
                      <input type="date" value={p.caduca ?? ""} onChange={(e) => cambiar(p.k, { caduca: e.target.value || null, caduca_estimada: false })} aria-label="Caduca"
                        style={{ ...estiloInput, width: 132, padding: "6px 6px", fontSize: 12.5 }} />
                      <select value={p.ubicacion} onChange={(e) => cambiar(p.k, { ubicacion: e.target.value as Ubicacion })} aria-label="Dónde está"
                        style={{ ...estiloInput, width: 46, padding: "6px 2px", fontSize: 14 }}>
                        {(Object.keys(UBICACIONES) as Ubicacion[]).map((x) => <option key={x} value={x}>{UBICACIONES[x].icon}</option>)}
                      </select>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}

          {noSalen.length > 0 && (
            <section style={{ marginBottom: 14 }}>
              <Etiqueta>No sale en las fotos</Etiqueta>
              <p style={{ fontSize: 12.5, color: BCN.humo, margin: "-2px 0 8px 3px" }}>Marca lo que ya no tengáis. Lo demás se queda como está.</p>
              <div style={{ background: "white", borderRadius: 14, border: `1px solid ${BCN.arenaOsc}`, overflow: "hidden" }}>
                {noSalen.map((i, n) => {
                  const marcado = quitar.has(i.id);
                  return (
                    <button key={i.id}
                      onClick={() => setQuitar((prev) => { const s = new Set(prev); if (s.has(i.id)) s.delete(i.id); else s.add(i.id); return s; })}
                      style={{
                        width: "100%", display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", border: "none", cursor: "pointer", textAlign: "left",
                        background: "white", borderBottom: n === noSalen.length - 1 ? "none" : `1px solid ${BCN.arena}`,
                      }}>
                      <span style={{
                        width: 20, height: 20, borderRadius: 6, flexShrink: 0, border: `2px solid ${marcado ? BCN.teja : BCN.arenaOsc}`,
                        background: marcado ? BCN.teja : "white", color: "white", fontSize: 12, fontWeight: 800,
                        display: "flex", alignItems: "center", justifyContent: "center",
                      }}>{marcado ? "✓" : ""}</span>
                      <span style={{ fontSize: 14, color: BCN.tinta, textDecoration: marcado ? "line-through" : "none" }}>{i.nombre}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          <Boton onClick={guardar} disabled={!productos.length && !quitar.size} color={VERDE}>
            Guardar en la nevera
          </Boton>
        </>
      )}
    </Hoja>
  );
}
