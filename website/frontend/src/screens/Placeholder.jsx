export default function Placeholder({ title, detail }) {
  return (
    <section>
      <h1>{title}</h1>
      <p className="lede">{detail}</p>
      <div className="empty">This screen is reserved for the next implementation stage.</div>
    </section>
  );
}
