import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';

const SectionHeader = ({
  eyebrow,
  title,
  actionTo,
  actionLabel = 'View all',
  action,
}) => (
  <div className="zn-section-head">
    <div className="zn-section-heading">
      {eyebrow ? <p className="zn-eyebrow">{eyebrow}</p> : null}
      <h2 className="zn-section-title">{title}</h2>
    </div>
    {action || (actionTo ? (
      <Link to={actionTo} className="zn-view-all">
        {actionLabel}
        <ArrowRight size={15} aria-hidden="true" />
      </Link>
    ) : null)}
  </div>
);

export default SectionHeader;
