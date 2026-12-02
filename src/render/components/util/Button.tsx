import React from 'react';

type Colors = 'blue' | 'green' | 'red' | 'ghost' | 'none';

interface PropTypes {
  color?: Colors,
  onClick?: () => void,
  disabled?: boolean,
  children?: React.ReactNode,
  className?: string,
  type?: 'button' | 'submit' | 'reset',
  size?: 'sm' | 'md' | 'lg',
}

const colorMap: Record<Colors, string> = {
  blue: 'btn-primary',
  green: 'btn-success',
  red: 'btn-danger',
  ghost: 'btn-ghost',
  none: 'btn-secondary',
};

const sizeMap: Record<string, string> = {
  sm: 'px-3 py-1 text-xs',
  md: 'px-4 py-2 text-sm',
  lg: 'px-6 py-3 text-base',
};

const Button: React.FC<PropTypes> = ({
  color = 'blue',
  type = 'button',
  onClick = () => {},
  disabled = false,
  children = null,
  className = '',
  size = 'md',
}) => (
  <button
    type={type}
    className={`
      ${colorMap[color]}
      ${sizeMap[size]}
      ${className}
    `}
    onClick={onClick}
    disabled={disabled}
  >
    {children}
  </button>
);

export default Button;
