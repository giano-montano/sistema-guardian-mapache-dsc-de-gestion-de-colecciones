// Roles con sus permisos por acción (RF-52) y lo que cada rol no ve (RF-57). Los roles precargados son un borrador
// (P-04): se editan como cualquier otro. La API verifica cada permiso y que siempre quede un administrador (RF-53).
import { useState } from "react";
import { ACCIONES, MODULOS, OCULTABLES_EXTRA } from "@matp/esquemas";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Casilla, ErrorDe, useAlGuardar, useCampos } from "@/componentes/comunes";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { api, leer } from "@/lib/api";
import { useSesion } from "@/lib/sesion";

const CLAVE_ROLES = "roles";

const NOMBRE_MODULO: Record<(typeof MODULOS)[number], string> = {
  piezas: "Piezas",
  colecciones: "Colecciones",
  vocabularios: "Vocabularios",
  importacion: "Importación",
  consulta: "Consulta y reportes",
  seguridad: "Seguridad",
  configuracion: "Configuración",
  estado_ubicacion: "Estado y ubicación",
};
const NOMBRE_ACCION: Record<(typeof ACCIONES)[number], string> = {
  ver: "Ver",
  crear: "Crear",
  editar: "Editar",
  aprobar: "Aprobar",
  exportar: "Exportar",
};
const NOMBRE_OCULTABLE: Record<(typeof OCULTABLES_EXTRA)[number], string> = {
  fotos: "Fotografías",
  documentos: "Documentos",
  datos_origen: "Datos de origen de la importación",
};
// `estado_ubicacion` ya no se usa: el estado y la ubicación piden `piezas:editar`, como dice la ERS. Si un rol lo tiene,
// se conserva al guardar, pero no se ofrece.
const MODULOS_VISIBLES = MODULOS.filter((m) => m !== "estado_ubicacion");

type RolDetalle = Awaited<ReturnType<typeof leerRoles>>[number];
const leerRoles = () => leer(api.acceso.roles.$get());

export function Roles() {
  const { puede } = useSesion();
  const roles = useQuery({ queryKey: [CLAVE_ROLES], queryFn: leerRoles });
  const [elegido, setElegido] = useState<number | "nuevo" | null>(null);
  const rol = typeof elegido === "number" ? roles.data?.find((r) => r.id === elegido) : undefined;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="space-y-2">
        <ErrorDe error={roles.error} />
        {roles.data?.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => setElegido(r.id)}
            className={`w-full rounded-md border p-3 text-left text-sm hover:bg-muted ${elegido === r.id ? "bg-muted" : ""}`}
          >
            <span className="font-medium">{r.nombre}</span>{" "}
            {r.precargado && <Badge variant="outline">Precargado</Badge>}
            <span className="block text-muted-foreground">
              {r.usuarios} {r.usuarios === 1 ? "usuario" : "usuarios"} · {r.permisos.length} permisos
              {r.ocultos.length > 0 && ` · oculta ${r.ocultos.length}`}
            </span>
          </button>
        ))}
        {puede("seguridad:crear") && (
          <Button variant="outline" className="w-full" onClick={() => setElegido("nuevo")}>
            Nuevo rol
          </Button>
        )}
      </div>
      <div className="space-y-4">
        {elegido === "nuevo" && <EditorRol key="nuevo" onCreado={setElegido} />}
        {rol && <EditorRol key={rol.id} rol={rol} />}
        {rol && <VisibilidadRol key={`v${rol.id}`} rol={rol} />}
        {elegido === null && (
          <p className="text-sm text-muted-foreground">Elige un rol para ver o cambiar sus permisos.</p>
        )}
      </div>
    </div>
  );
}

function EditorRol({ rol, onCreado }: { rol?: RolDetalle; onCreado?: (id: number) => void }) {
  const { puede } = useSesion();
  const editable = rol ? puede("seguridad:editar") : puede("seguridad:crear");
  const [nombre, setNombre] = useState(rol?.nombre ?? "");
  const [descripcion, setDescripcion] = useState(rol?.descripcion ?? "");
  const [permisos, setPermisos] = useState(new Set(rol?.permisos ?? []));
  const alGuardar = useAlGuardar(CLAVE_ROLES);
  const guardar = useMutation({
    mutationFn: () => {
      const json = {
        nombre,
        descripcion: descripcion.trim() || null,
        permisos: [...permisos] as Parameters<typeof api.acceso.roles.$post>[0]["json"]["permisos"],
      };
      return rol
        ? leer(api.acceso.roles[":id"].$put({ param: { id: String(rol.id) }, json })).then(() => rol.id)
        : leer(api.acceso.roles.$post({ json })).then((r) => r.id);
    },
    onSuccess: async (id) => {
      await alGuardar(rol ? "Rol guardado" : "Rol creado");
      onCreado?.(id);
    },
  });
  const alternar = (permiso: string) =>
    setPermisos((actual) => {
      const nuevo = new Set(actual);
      if (!nuevo.delete(permiso)) nuevo.add(permiso);
      return nuevo;
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{rol ? rol.nombre : "Nuevo rol"}</CardTitle>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <ErrorDe error={guardar.error} />
          <Field>
            <FieldLabel htmlFor="rol-nombre">Nombre</FieldLabel>
            <Input id="rol-nombre" value={nombre} disabled={!editable} onChange={(e) => setNombre(e.target.value)} />
          </Field>
          <Field>
            <FieldLabel htmlFor="rol-descripcion">Descripción</FieldLabel>
            <Textarea
              id="rol-descripcion"
              rows={2}
              value={descripcion}
              disabled={!editable}
              onChange={(e) => setDescripcion(e.target.value)}
            />
          </Field>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Módulo</TableHead>
                  {ACCIONES.map((a) => (
                    <TableHead key={a} className="text-center">
                      {NOMBRE_ACCION[a]}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {MODULOS_VISIBLES.map((m) => (
                  <TableRow key={m}>
                    <TableCell>{NOMBRE_MODULO[m]}</TableCell>
                    {ACCIONES.map((a) => (
                      <TableCell key={a} className="text-center">
                        <input
                          type="checkbox"
                          className="size-4 accent-primary"
                          aria-label={`${NOMBRE_MODULO[m]}: ${NOMBRE_ACCION[a]}`}
                          checked={permisos.has(`${m}:${a}`)}
                          disabled={!editable}
                          onChange={() => alternar(`${m}:${a}`)}
                        />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {editable && (
            <Button onClick={() => guardar.mutate()} disabled={guardar.isPending || !nombre.trim()}>
              {rol ? "Guardar permisos" : "Crear rol"}
            </Button>
          )}
        </FieldGroup>
      </CardContent>
    </Card>
  );
}

/** Lo que el rol no ve (RF-57): campos de la ficha, fotos y documentos. Por omisión, todo es visible (P-05). */
function VisibilidadRol({ rol }: { rol: RolDetalle }) {
  const { puede } = useSesion();
  const campos = useCampos();
  const editable = puede("configuracion:editar");
  const [ocultos, setOcultos] = useState(new Set(rol.ocultos));
  const alGuardar = useAlGuardar(CLAVE_ROLES);
  const guardar = useMutation({
    mutationFn: () =>
      leer(
        api.acceso.roles[":id"].visibilidad.$put({ param: { id: String(rol.id) }, json: { ocultos: [...ocultos] } }),
      ),
    onSuccess: () => alGuardar("Visibilidad guardada"),
  });
  const ocultables = [
    ...(campos.data ?? [])
      .filter((c) => c.clave !== "denominacion" && (c.activo || ocultos.has(c.clave)))
      .map((c) => [c.clave, c.etiqueta] as const),
    ...OCULTABLES_EXTRA.map((c) => [c, NOMBRE_OCULTABLE[c]] as const),
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Lo que este rol no ve</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Lo marcado no aparece en la ficha, la búsqueda, el historial ni las exportaciones de los usuarios con este
          rol. La denominación siempre se ve.
        </p>
        <ErrorDe error={guardar.error ?? campos.error} />
        <div className="grid gap-2 sm:grid-cols-2">
          {ocultables.map(([clave, etiqueta]) => (
            <Casilla
              key={clave}
              checked={ocultos.has(clave)}
              disabled={!editable}
              onChange={() =>
                setOcultos((actual) => {
                  const nuevo = new Set(actual);
                  if (!nuevo.delete(clave)) nuevo.add(clave);
                  return nuevo;
                })
              }
            >
              {etiqueta}
            </Casilla>
          ))}
        </div>
        {editable && (
          <Button onClick={() => guardar.mutate()} disabled={guardar.isPending}>
            Guardar visibilidad
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
