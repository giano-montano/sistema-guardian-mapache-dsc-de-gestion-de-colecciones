// Marco de las pantallas con sesión: menú lateral por temas, con lo que espera trabajo contado (RF-06, RF-27, RF-40), según
// los permisos; búsqueda rápida siempre a mano y la pantalla actual. En un teléfono, el menú se abre con un botón (RNF-01).
import { type FormEvent, type ReactNode, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  BookOpen,
  ClipboardCheck,
  CodeXml,
  FileChartColumn,
  FileUp,
  FolderTree,
  House,
  ImageOff,
  ListX,
  MapPinned,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Route,
  ScanSearch,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import { useTheme } from "next-themes";
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { CambiarContrasena } from "@/componentes/CambiarContrasena";
import { useResumen } from "@/componentes/comunes";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, leer } from "@/lib/api";
import { type PasoRecorrido, iniciarRecorrido } from "@/lib/recorrido";
import { useCerrarSesion, useSesion } from "@/lib/sesion";
import { cn } from "@/lib/utils";

/** El recorrido de bienvenida: dónde está cada cosa. Los pasos de lo que el rol no ve se saltan solos. */
export const RECORRIDO_GENERAL: PasoRecorrido[] = [
  {
    titulo: "Bienvenido a Colecciones MATP",
    texto:
      "Aquí se registran y se consultan las piezas del museo. Este recorrido dura un minuto y te muestra dónde está cada cosa.",
  },
  {
    en: "[data-recorrido=menu-trabajo]",
    titulo: "Tu trabajo de todos los días",
    texto: "En Piezas buscas y consultas el catálogo. Con Nueva pieza registras una. Colecciones las agrupa.",
    lado: "right",
  },
  {
    en: "[data-recorrido=menu-por-atender]",
    titulo: "Lo que espera trabajo",
    texto:
      "El número ocre dice cuántas piezas esperan algo: un código, datos obligatorios, fotografías o revisión. Entra y resuélvelas una por una.",
    lado: "right",
  },
  {
    en: "[data-recorrido=menu-catalogos-e-informes]",
    titulo: "Cargas, vocabularios y reportes",
    texto:
      "Importación registra muchas piezas desde un Excel. Vocabularios guarda las palabras que el museo acepta. Reportes resume el catálogo.",
    lado: "right",
  },
  {
    en: "[data-recorrido=menu-administracion]",
    titulo: "Administración",
    texto: "Usuarios y permisos, el registro de todos los cambios y lo que el museo puede ajustar por su cuenta.",
    lado: "right",
  },
  {
    en: "[data-recorrido=buscar-global]",
    titulo: "Busca desde cualquier pantalla",
    texto: "Escribe un código en cualquier formato, o parte del nombre de una pieza, y presiona Enter.",
    lado: "bottom",
  },
  {
    en: "[data-recorrido=inicio-tareas]",
    titulo: "Empieza por aquí",
    texto: "Cada recuadro abre la lista de piezas que esperan algo. Es la forma más rápida de saber qué hacer hoy.",
    lado: "bottom",
  },
  {
    en: "[data-recorrido=boton-recorrido]",
    titulo: "Vuelve a verlo cuando quieras",
    texto: "Este botón repite el recorrido. Muchas pantallas tienen además el suyo y un «¿Cómo funciona?».",
    lado: "bottom",
  },
];

interface Enlace {
  a: string;
  texto: string;
  icono: ReactNode;
  ver: boolean;
  contador?: number | null;
  /** Solo se marca en la ruta exacta: «Piezas» no se ilumina en una de sus listas. */
  exacto?: boolean;
}

const CLAVE_COLAPSADO = "matp:menu-colapsado";

/** Si el menú lateral quedó colapsado la última vez: una preferencia de este navegador, nada más. */
function leerColapsado() {
  try {
    return localStorage.getItem(CLAVE_COLAPSADO) === "si";
  } catch {
    return false;
  }
}

/** Cambia entre el tema claro y el oscuro. El ícono muestra a cuál se pasa. */
function BotonTema() {
  const { resolvedTheme, setTheme } = useTheme();
  const oscuro = resolvedTheme === "dark";
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={oscuro ? "Cambiar al tema claro" : "Cambiar al tema oscuro"}
      title={oscuro ? "Tema claro" : "Tema oscuro"}
      onClick={() => setTheme(oscuro ? "light" : "dark")}
    >
      {oscuro ? <Sun /> : <Moon />}
    </Button>
  );
}

export function Marco() {
  const { sesion, isPending, puede, ve } = useSesion();
  const cerrarSesion = useCerrarSesion();
  const ubicacion = useLocation();
  const navegar = useNavigate();
  const [menuAbierto, setMenuAbierto] = useState(false);
  // En pantallas anchas el menú se puede reducir a sus íconos; en el teléfono siempre se abre entero.
  const [colapsado, setColapsado] = useState(leerColapsado);
  const alternarColapsado = () => {
    const nuevo = !colapsado;
    setColapsado(nuevo);
    try {
      localStorage.setItem(CLAVE_COLAPSADO, nuevo ? "si" : "no");
    } catch {
      // Sin almacenamiento (ventana privada): la preferencia dura hasta recargar.
    }
  };
  const mini = colapsado ? "lg:sr-only" : "";
  const conCatalogo = Boolean(sesion) && puede("consulta:ver");
  // El logo de la institución (RF-59). Si el bucket no está disponible, el menú sigue sin él.
  const logo = useQuery({
    queryKey: ["logo-institucion"],
    queryFn: () => leer(api.adjuntos.institucion.logo.$get()),
    enabled: conCatalogo,
    staleTime: 60_000,
    retry: false,
  });
  const resumen = useResumen();

  if (isPending) return <p className="p-8 text-muted-foreground">Cargando…</p>;
  if (!sesion) return <Navigate to="/ingresar" replace state={{ desde: ubicacion.pathname }} />;

  const r = resumen.data;
  const grupos: { titulo: string; enlaces: Enlace[] }[] = [
    {
      titulo: "Trabajo",
      enlaces: [
        { a: "/", texto: "Inicio", icono: <House />, ver: true, exacto: true },
        { a: "/piezas", texto: "Piezas", icono: <Search />, ver: conCatalogo, exacto: true },
        { a: "/piezas/nueva", texto: "Nueva pieza", icono: <Plus />, ver: puede("piezas:crear") },
        { a: "/colecciones", texto: "Colecciones", icono: <FolderTree />, ver: puede("colecciones:ver") },
        { a: "/ubicaciones", texto: "Mapa de ubicaciones", icono: <MapPinned />, ver: conCatalogo && ve("ubicacion") },
        { a: "/piezas/significado", texto: "Buscar por significado", icono: <Sparkles />, ver: Boolean(sesion.ia) },
      ],
    },
    {
      titulo: "Por atender",
      enlaces: [
        {
          a: "/piezas/pendientes-de-codigo",
          texto: "Pendientes de código",
          icono: <ScanSearch />,
          ver: conCatalogo && typeof r?.pendientesDeCodigo === "number",
          contador: r?.pendientesDeCodigo,
        },
        {
          a: "/piezas/incompletas",
          texto: "Fichas incompletas",
          icono: <ListX />,
          ver: conCatalogo,
          contador: r?.incompletas,
        },
        {
          a: "/piezas/sin-fotos",
          texto: "Sin fotografías",
          icono: <ImageOff />,
          ver: conCatalogo && typeof r?.sinFotos === "number",
          contador: r?.sinFotos,
        },
        {
          a: "/piezas/curacion",
          texto: "Curación",
          icono: <ClipboardCheck />,
          ver: puede("piezas:aprobar"),
          contador: r?.enCuracion,
        },
      ],
    },
    {
      titulo: "Catálogos e informes",
      enlaces: [
        { a: "/importacion", texto: "Importación", icono: <FileUp />, ver: puede("importacion:ver") },
        {
          a: "/vocabularios",
          texto: "Vocabularios",
          icono: <BookOpen />,
          ver: puede("configuracion:ver") || puede("piezas:editar"),
        },
        { a: "/reportes", texto: "Reportes", icono: <FileChartColumn />, ver: conCatalogo },
      ],
    },
    {
      titulo: "Administración",
      enlaces: [
        { a: "/seguridad", texto: "Usuarios, roles y auditoría", icono: <ShieldCheck />, ver: puede("seguridad:ver") },
        { a: "/configuracion", texto: "Configuración", icono: <Settings />, ver: puede("configuracion:ver") },
        {
          a: "/documentacion-api",
          texto: "Documentación de la API",
          icono: <CodeXml />,
          ver: puede("configuracion:ver"),
        },
      ],
    },
  ];

  /** Un código o una palabra desde cualquier pantalla: abre la búsqueda con ese texto (RF-41, RF-42). */
  const buscar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const entrada = new FormData(e.currentTarget).get("q");
    const q = String(entrada ?? "").trim();
    setMenuAbierto(false);
    void navegar(q ? `/piezas?q=${encodeURIComponent(q)}` : "/piezas");
    e.currentTarget.reset();
  };

  return (
    <div
      className={cn(
        "min-h-screen bg-background lg:grid lg:transition-[grid-template-columns] lg:duration-250 lg:ease-salida print:block",
        colapsado ? "lg:grid-cols-[4.25rem_minmax(0,1fr)]" : "lg:grid-cols-[15.5rem_minmax(0,1fr)]",
      )}
    >
      {menuAbierto && (
        <button
          type="button"
          aria-label="Cerrar el menú"
          className="fixed inset-0 z-30 bg-foreground/30 lg:hidden print:hidden"
          onClick={() => setMenuAbierto(false)}
        />
      )}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 -translate-x-full flex-col overflow-y-auto overscroll-contain border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[translate,visibility] duration-250 ease-salida",
          "lg:sticky lg:top-0 lg:h-screen lg:w-auto lg:translate-x-0 lg:overflow-x-hidden print:hidden",
          menuAbierto ? "translate-x-0" : "max-lg:invisible",
        )}
      >
        <div
          className={cn("flex items-center gap-2 border-b border-sidebar-border px-4 py-4", colapsado && "lg:px-3.5")}
        >
          <Link
            to="/"
            title={colapsado ? "Colecciones MATP" : undefined}
            className="flex min-w-0 flex-1 items-center gap-2"
            onClick={() => setMenuAbierto(false)}
          >
            {logo.data?.url ? (
              <img
                src={logo.data.url}
                alt=""
                width={36}
                height={36}
                className="size-9 rounded-md bg-card object-contain p-0.5 ring-1 ring-sidebar-border"
              />
            ) : (
              <span className="grid size-9 shrink-0 place-items-center rounded-md bg-sidebar-primary text-sm font-bold text-sidebar-primary-foreground">
                M
              </span>
            )}
            <span className={cn("min-w-0 leading-tight", mini)}>
              <span className="block font-heading text-sm font-semibold text-foreground">Colecciones MATP</span>
              <span className="block truncate text-xs text-muted-foreground">Gestión del museo</span>
            </span>
          </Link>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Cerrar el menú"
            className="lg:hidden"
            onClick={() => setMenuAbierto(false)}
          >
            <X />
          </Button>
        </div>
        <nav aria-label="Principal" className={cn("flex-1 space-y-4 px-2 py-3", colapsado && "lg:space-y-2")}>
          {grupos.map((g) => {
            const visibles = g.enlaces.filter((e) => e.ver);
            if (!visibles.length) return null;
            return (
              <div
                key={g.titulo}
                data-recorrido={`menu-${g.titulo
                  .normalize("NFD")
                  .replace(/\p{M}/gu, "")
                  .toLowerCase()
                  .replaceAll(" ", "-")}`}
              >
                <p
                  className={cn(
                    "px-2 pb-1 text-[0.7rem] font-medium tracking-wide text-muted-foreground uppercase",
                    mini,
                  )}
                >
                  {g.titulo}
                </p>
                {colapsado && <hr aria-hidden className="mx-2 mb-2 hidden border-sidebar-border lg:block" />}
                <ul className="space-y-0.5">
                  {visibles.map((e) => (
                    <li key={e.a}>
                      <NavLink
                        to={e.a}
                        end={e.exacto}
                        viewTransition
                        onClick={() => setMenuAbierto(false)}
                        title={
                          colapsado
                            ? e.contador
                              ? `${e.texto} (${e.contador.toLocaleString("es-PE")})`
                              : e.texto
                            : undefined
                        }
                        className={({ isActive }) =>
                          cn(
                            "relative flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm transition-colors duration-150 [&_svg]:size-4 [&_svg]:shrink-0",
                            colapsado && "lg:justify-center lg:px-0 lg:py-2",
                            isActive
                              ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground [&_svg]:text-sidebar-primary"
                              : "text-sidebar-foreground hover:bg-sidebar-accent/55 hover:text-foreground [&_svg]:text-muted-foreground",
                          )
                        }
                      >
                        {e.icono}
                        <span className={cn("min-w-0 flex-1 truncate", mini)}>{e.texto}</span>
                        {Boolean(e.contador) && (
                          <span
                            className={cn(
                              "rounded-full bg-atencion px-1.5 text-xs font-semibold text-atencion-foreground tabular-nums",
                              colapsado && "lg:absolute lg:top-0 lg:right-0.5 lg:px-1 lg:text-[0.6rem] lg:leading-4",
                            )}
                          >
                            {e.contador!.toLocaleString("es-PE")}
                          </span>
                        )}
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-20 border-b bg-card print:hidden">
          <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 lg:px-6">
            <Button
              variant="outline"
              size="icon"
              aria-label="Abrir el menú"
              aria-expanded={menuAbierto}
              className="lg:hidden"
              onClick={() => setMenuAbierto(true)}
            >
              <Menu />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={colapsado ? "Expandir el menú lateral" : "Colapsar el menú lateral"}
              aria-pressed={colapsado}
              title={colapsado ? "Expandir el menú" : "Colapsar el menú"}
              className="hidden lg:inline-flex"
              onClick={alternarColapsado}
            >
              {colapsado ? <PanelLeftOpen /> : <PanelLeftClose />}
            </Button>
            {conCatalogo && (
              <form
                onSubmit={buscar}
                role="search"
                className="relative min-w-40 flex-1 sm:max-w-md"
                data-recorrido="buscar-global"
              >
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  name="q"
                  type="search"
                  aria-label="Buscar piezas por código o por texto"
                  placeholder="Buscar por código o por texto…"
                  className="pl-8"
                />
              </form>
            )}
            <div className="ml-auto flex items-center gap-2 text-sm">
              <span className="hidden text-right leading-tight md:block">
                <span className="block font-medium">{sesion.usuario.nombre}</span>
                {sesion.rol && <span className="block text-xs text-muted-foreground">{sesion.rol}</span>}
              </span>
              <Button
                variant="ghost"
                size="sm"
                data-recorrido="boton-recorrido"
                onClick={() => void iniciarRecorrido(RECORRIDO_GENERAL)}
              >
                <Route data-icon="inline-start" />
                <span className="max-sm:sr-only">Recorrido</span>
              </Button>
              <BotonTema />
              <CambiarContrasena />
              <Button variant="outline" size="sm" onClick={() => void cerrarSesion()}>
                Salir
              </Button>
            </div>
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 lg:px-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
