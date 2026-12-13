import { useEffect, useRef, useState } from 'react';

export default function ProductDescription({ description }) {
  const [expanded, setExpanded] = useState(false);
  const [canExpand, setCanExpand] = useState(false);
  const textRef = useRef(null);

  useEffect(() => {
    const el = textRef.current;
    if (!el || expanded) return;

    const checkOverflow = () => {
      setCanExpand(el.scrollHeight > el.clientHeight + 1);
    };

    checkOverflow();

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(checkOverflow);
      observer.observe(el);
      return () => observer.disconnect();
    }

    window.addEventListener('resize', checkOverflow);
    return () => window.removeEventListener('resize', checkOverflow);
  }, [description, expanded]);

  if (!description) {
    return <div className="card-desc-wrap" />;
  }

  return (
    <div className="card-desc-wrap">
      <p ref={textRef} className={`card-desc ${expanded ? '' : 'clamped'}`}>
        {description}
      </p>
      {(canExpand || expanded) && (
        <button
          type="button"
          className="link-btn card-read-more"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded ? 'Read less' : 'Read more'}
        </button>
      )}
    </div>
  );
}
