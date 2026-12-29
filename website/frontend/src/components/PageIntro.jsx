import { Decode } from '../fx/Words.jsx';

// The top of every "How it works" page: a title and one plain-English line.
export default function PageIntro({ title, children, actions }) {
  return (
    <header className="intro">
      <div>
        <h1>
          <Decode>{title}</Decode>
        </h1>
        <p>{children}</p>
      </div>
      {actions && <div className="intro-actions">{actions}</div>}
    </header>
  );
}
