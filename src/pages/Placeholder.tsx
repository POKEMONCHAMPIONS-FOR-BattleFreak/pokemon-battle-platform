export function Placeholder({ title, description }: { title: string; description: string }) {
  return (
    <section className="rounded-2xl border border-white/10 bg-slate-900 p-8">
      <p className="text-xs font-semibold tracking-[0.2em] text-cyan-300">COMING IN DEVELOPMENT</p>
      <h1 className="mt-3 text-3xl font-black">{title}</h1>
      <p className="mt-3 text-slate-400">{description}</p>
    </section>
  );
}
