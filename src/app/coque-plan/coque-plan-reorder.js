import { useState } from "react";

// Listes de gauche des plans (Coque, juges, entrée) : glisser une ligne pour la déplacer
// dans son groupe (ex. mettre les WC ensemble). L'ordre du tableau est enregistré tel quel.

// Déplace l'élément `id` juste avant (ou après) `targetId`.
export function moveInList(list, id, targetId, after) {
  if (!id || !targetId || id === targetId) return list;
  const moving = list.find((item) => item.id === id);
  const rest = list.filter((item) => item.id !== id);
  const index = rest.findIndex((item) => item.id === targetId);
  if (!moving || index < 0) return list;
  rest.splice(after ? index + 1 : index, 0, moving);
  return rest;
}

// Copie placée juste sous l'original.
export function insertAfter(list, id, copy) {
  const index = list.findIndex((item) => item.id === id);
  return index < 0 ? [...list, copy] : [...list.slice(0, index + 1), copy, ...list.slice(index + 1)];
}

// onMove(id, targetId, after) : appliqué au lâcher, seulement dans le même groupe.
export function useListReorder(onMove) {
  const [drag, setDrag] = useState(null); // { id, group, overId, after }
  const rowProps = (id, group) => ({
    draggable: true,
    onDragStart: (event) => {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", id);
      setDrag({ id, group, overId: null, after: false });
    },
    onDragOver: (event) => {
      if (!drag || drag.group !== group) return;
      event.preventDefault();
      const rect = event.currentTarget.getBoundingClientRect();
      const after = event.clientY > rect.top + rect.height / 2;
      if (drag.overId !== id || drag.after !== after) setDrag({ ...drag, overId: id, after });
    },
    onDrop: (event) => {
      event.preventDefault();
      if (drag?.group === group) onMove(drag.id, id, drag.after);
      setDrag(null);
    },
    onDragEnd: () => setDrag(null),
  });
  const rowClass = (id) =>
    drag?.id === id ? "is-moving" : drag?.overId === id ? (drag.after ? "is-drop-after" : "is-drop-before") : "";
  return { rowProps, rowClass };
}
