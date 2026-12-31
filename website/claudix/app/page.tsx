import Image from "next/image";
import Link from "next/link";
import { SiteFooter } from "./components/SiteFooter";
import { SiteHeader } from "./components/SiteHeader";
import { Ticket } from "./components/Ticket";
import { WHATSAPP_URL } from "./lib/contacto";
import { allLessons, formatTime, publishedLessons, videoUrl } from "./lib/curso";
import { featureMenu, plans } from "./lib/planes";

const wrap = "mx-auto max-w-7xl px-5 md:px-8";
const button = "inline-block rounded-sm px-7 py-4 text-lg font-bold transition-colors";

const equipment = ["Computadora de escritorio", "Impresora térmica de 80 mm", "Mouse", "Teclado"];

export default function LandingPage() {
  return (
    <div className="flex min-h-screen flex-col overflow-x-clip">
      <SiteHeader />
      <main className="flex-1">
        <section className="bg-tomato text-white">
          <div className="awning" aria-hidden="true" />
          <div className={`${wrap} grid items-center gap-12 pb-20 pt-10 lg:grid-cols-[5fr_7fr] lg:pb-24 lg:pt-12`}>
            <div>
              <h1 className="sign text-[clamp(3.5rem,9vw,7.25rem)]">Toma la orden, cocina y cobra.</h1>
              <p className="mt-6 max-w-md text-xl leading-relaxed">
                Cloudix lleva la caja, la cocina, el inventario y las facturas de tu restaurante en un solo sistema.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className={`${button} bg-mustard text-ink hover:bg-white`}>
                  Pedir una demo
                </a>
                <Link href="/videos" className={`${button} border-2 border-white hover:bg-white hover:text-ink`}>
                  Ver cómo funciona
                </Link>
              </div>
            </div>
            <div className="relative lg:-mr-[max(2rem,calc((100vw-80rem)/2+2rem))]">
              <div className="rounded-lg bg-ink p-2.5 lg:rounded-r-none lg:pr-0">
                <Image
                  src="/producto/venta.webp"
                  width={1600}
                  height={900}
                  priority
                  sizes="(min-width: 1024px) 60vw, 100vw"
                  alt="Pantalla de Venta de Cloudix con la orden de la mesa 3"
                  className="rounded lg:rounded-r-none"
                />
              </div>
              <Ticket className="relative -mt-10 ml-auto mr-4 rotate-3 lg:absolute lg:-bottom-16 lg:left-8 lg:mr-0 lg:mt-0 lg:-rotate-3" />
            </div>
          </div>
        </section>

        <section id="funciones" className={`${wrap} py-20 md:py-28`}>
          <h2 className="sign max-w-4xl text-5xl md:text-7xl">Piensa en lo que pasa un viernes a las ocho.</h2>
          <div className="mt-14 grid gap-6 lg:grid-cols-12">
            <article className="flex flex-col justify-between gap-10 bg-mustard p-7 md:p-10 lg:col-span-7">
              <div>
                <h3 className="sign text-4xl md:text-5xl">«Nos divide la cuenta, por favor».</h3>
                <p className="mt-4 max-w-lg text-lg leading-relaxed">
                  Marcas qué paga cada persona, plato por plato, y salen las facturas separadas. Sin calculadora.
                </p>
              </div>
              <Image src="/producto/dividir.webp" width={1100} height={826} sizes="(min-width: 1024px) 55vw, 100vw" alt="Cobro de la mesa 3 dividido entre dos personas" className="rounded-lg" />
            </article>
            <article className="flex flex-col justify-between gap-10 bg-ink p-7 text-white md:p-10 lg:col-span-5">
              <div>
                <h3 className="sign text-4xl md:text-5xl">¿Cuánto te cuesta esa burger?</h3>
                <p className="mt-4 text-lg leading-relaxed">
                  En el ejemplo se vende a RD$ 550 y sus ingredientes cuestan RD$ 95.97. Cada venta los descuenta del inventario.
                </p>
              </div>
              <Image src="/producto/receta.webp" width={690} height={762} sizes="(min-width: 1024px) 30vw, 100vw" alt="Receta de una hamburguesa con el costo de sus ingredientes" className="mx-auto w-full max-w-md rounded-lg" />
            </article>
            <article className="grid items-center gap-10 bg-tomato p-7 text-white md:grid-cols-2 md:p-10 lg:col-span-12">
              <div>
                <h3 className="sign text-4xl md:text-5xl">«La picaña, ¿en qué término?»</h3>
                <p className="mt-4 max-w-md text-lg leading-relaxed">
                  El sistema pregunta lo que hace falta antes de mandar el plato. A la cocina le llega claro y nadie vuelve a la mesa a preguntar.
                </p>
              </div>
              <Image src="/producto/opciones.webp" width={928} height={677} sizes="(min-width: 768px) 45vw, 100vw" alt="Ventana para elegir el término de la carne" className="rounded-lg" />
            </article>
          </div>
        </section>

        <section className="bg-mustard text-ink">
          <div className={`${wrap} py-20 md:py-28`}>
            <h2 className="sign text-6xl md:text-8xl">La carta</h2>
            <p className="mt-4 max-w-xl text-lg">Todo lo que hace Cloudix y el plan desde el que lo tienes.</p>
            <div className="mt-14 grid gap-x-16 gap-y-14 lg:grid-cols-2">
              {featureMenu.map((group) => (
                <div key={group.title}>
                  <h3 className="sign border-b-4 border-ink pb-3 text-4xl">{group.title}</h3>
                  <ul className="mt-6 flex flex-col gap-6">
                    {group.items.map((item) => (
                      <li key={item.name}>
                        <p className="flex items-baseline gap-3 text-lg font-bold">
                          <span>{item.name}</span>
                          <span className="leader" aria-hidden="true" />
                          <span>{item.plan}</span>
                        </p>
                        <p className="mt-0.5">{item.detail}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <p className="mt-14 max-w-3xl text-lg">
              También maneja sucursales, personal, entregas a domicilio y el cierre de caja de cada día.
            </p>
          </div>
        </section>

        <section id="planes" className={`${wrap} py-20 md:py-28`}>
          <h2 className="sign text-5xl md:text-7xl">Un precio fijo al mes.</h2>
          <div className="mt-14 grid sm:grid-cols-2 xl:grid-cols-4">
            {plans.map((plan) => (
              <article
                key={plan.name}
                className={`flex flex-col border-t-4 p-6 ${plan.recommended ? "border-tomato bg-tomato text-white" : "border-ink"}`}
              >
                <h3 className="text-xl font-bold">{plan.name}</h3>
                <p className="mt-4 flex items-baseline gap-2">
                  <span className="sign text-7xl">${plan.price}</span>
                  <span>US$ al mes</span>
                </p>
                <p className="mt-4 leading-relaxed xl:min-h-24">
                  {plan.recommended && <b>El que recomendamos. </b>}
                  {plan.audience}
                </p>
                <ul className="mt-6 flex flex-1 flex-col">
                  {plan.features.map((feature) => (
                    <li key={feature} className={`border-t py-2.5 ${plan.recommended ? "border-white/35" : ""}`}>{feature}</li>
                  ))}
                </ul>
                <a
                  href={WHATSAPP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`mt-8 rounded-sm px-5 py-3.5 text-center font-bold transition-colors ${
                    plan.recommended ? "bg-mustard text-ink hover:bg-white" : "bg-ink text-white hover:bg-tomato"
                  }`}
                >
                  Elegir {plan.name}
                </a>
              </article>
            ))}
          </div>
        </section>

        <section id="equipo" className="bg-ink text-white">
          <div className={`${wrap} grid items-center gap-14 py-20 md:py-28 lg:grid-cols-2`}>
            <div>
              <h2 className="sign text-5xl md:text-7xl">¿No tienes equipo? Lo llevamos nosotros.</h2>
              <p className="mt-6 max-w-lg text-lg leading-relaxed text-white/85">
                Te instalamos la estación completa, configurada y lista para facturar. El equipo es tuyo y se paga aparte de la suscripción.
              </p>
              <dl className="mt-10 flex flex-wrap gap-x-14 gap-y-8">
                <div className="flex flex-col-reverse">
                  <dt className="mt-2">US$, un solo pago</dt>
                  <dd className="sign text-7xl text-mustard">$300</dd>
                </div>
                <div className="flex flex-col-reverse">
                  <dt className="mt-2">US$ más, fuera de Santo Domingo</dt>
                  <dd className="sign text-7xl">$40</dd>
                </div>
              </dl>
            </div>
            <div>
              <Station />
              <ul className="mt-8 grid gap-x-8 sm:grid-cols-2">
                {equipment.map((item) => (
                  <li key={item} className="border-t border-white/25 py-3">{item}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section className={`${wrap} grid gap-12 py-20 md:py-28 lg:grid-cols-[5fr_7fr]`}>
          <div>
            <h2 className="sign text-5xl md:text-7xl">Aprende a usarlo antes de comprarlo.</h2>
            <p className="mt-6 max-w-md text-lg leading-relaxed text-muted-foreground">
              Un curso en video de {allLessons.length} lecciones, con ejemplos y ejercicios. Es abierto: míralo con tu equipo cuando quieras.
            </p>
            <Link href="/videos" className={`${button} mt-8 bg-ink text-white hover:bg-tomato`}>Ver el curso</Link>
          </div>
          <ul>
            {publishedLessons.map((lesson) => (
              <li key={lesson.slug} className="border-t-2 border-ink last:border-b-2">
                <Link href={`/videos/${lesson.slug}`} className="group flex items-center gap-5 py-5">
                  <Image src={videoUrl(lesson.video.file, "jpg")} width={176} height={99} unoptimized alt="" className="hidden w-44 rounded-sm sm:block" />
                  <span className="flex-1 text-xl font-bold leading-snug underline-offset-4 decoration-2 group-hover:underline">{lesson.title}</span>
                  <span className="tabular-nums">{formatTime(lesson.video.seconds)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section className="bg-tomato text-white">
          <div className="awning" aria-hidden="true" />
          <div className={`${wrap} flex flex-wrap items-end justify-between gap-10 pb-20 pt-12 md:pb-28`}>
            <h2 className="sign max-w-4xl text-[clamp(3.25rem,9vw,8rem)]">Enséñanos tu carta y te lo mostramos con tus platos.</h2>
            <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className={`${button} bg-mustard text-ink hover:bg-white`}>
              Escribir por WhatsApp
            </a>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}

/** Monitor con la app real y la impresora térmica al lado. */
function Station() {
  return (
    <div className="flex items-end gap-4 border-b-8 border-white/20 md:gap-8" aria-hidden="true">
      <div className="min-w-0 flex-1">
        <div className="rounded-lg bg-[#3a2f2a] p-2.5">
          <Image src="/producto/venta.webp" width={1600} height={900} sizes="(min-width: 1024px) 35vw, 70vw" alt="" className="rounded-sm" />
        </div>
        <div className="mx-auto h-10 w-20 bg-[#2b221e]" />
        <div className="mx-auto h-3 w-44 max-w-full rounded-t-md bg-[#3a2f2a]" />
      </div>
      <svg viewBox="0 0 130 150" className="w-24 shrink-0 md:w-32">
        <path fill="#fff" d="M32 0h66v72H32z" />
        <path stroke="#1d1512" strokeWidth="4" d="M42 14h46M42 27h30M42 40h38M42 53h24" />
        <path fill="#3a2f2a" d="M14 62h102l12 24v64H2V86z" />
        <path fill="#1d1512" d="M24 68h82v8H24z" />
        <path fill="#51433c" d="M2 86h126v8H2z" />
        <circle cx="108" cy="120" r="5" fill="#ffc42e" />
      </svg>
    </div>
  );
}
