"use client";

import { useEffect, useRef } from "react";

/* ============================================================
   El gesto de volver (deslizar desde el borde o el botón atrás)
   cierra lo último que se abrió — una hoja, una ficha, el chat,
   una foto — en vez de sacarte de la pantalla.

   Cada cosa abierta mete una entrada en el historial. Un único
   oyente de `popstate` cierra solo la de arriba, así con una ficha
   abierta encima de una hoja el gesto cierra la ficha y nada más.
   Si se cierra con su botón, se quita la entrada a mano y ese
   `popstate` se ignora para que no cierre la de debajo.
   ============================================================ */

interface Entrada { id: number; cerrar: () => void; porGesto: boolean }

const pila: Entrada[] = [];
let ignorar = 0;
let siguiente = 1;
let instalado = false;

function instalar() {
  if (instalado || typeof window === "undefined") return;
  instalado = true;
  window.addEventListener("popstate", () => {
    if (ignorar > 0) { ignorar--; return; }
    const arriba = pila.pop();
    if (arriba) { arriba.porGesto = true; arriba.cerrar(); }
  });
}

export function useAtras(abierta: boolean, onCerrar: () => void) {
  const cerrar = useRef(onCerrar);
  useEffect(() => { cerrar.current = onCerrar; });

  useEffect(() => {
    if (!abierta) return;
    instalar();
    const entrada: Entrada = { id: siguiente++, cerrar: () => cerrar.current(), porGesto: false };
    pila.push(entrada);
    window.history.pushState({ ...(window.history.state ?? {}), hojaAbierta: entrada.id }, "");

    return () => {
      if (entrada.porGesto) return;
      const i = pila.indexOf(entrada);
      if (i >= 0) pila.splice(i, 1);
      // Solo si seguimos en su entrada: si entretanto se ha ido a otra
      // pantalla, volver atrás deshace ese cambio de pantalla.
      if (window.history.state?.hojaAbierta === entrada.id) {
        ignorar++;
        window.history.back();
      }
    };
  }, [abierta]);
}
