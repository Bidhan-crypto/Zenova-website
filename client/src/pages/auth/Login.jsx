import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Lock, User } from 'lucide-react';
import AuthLayout from '../../components/auth/AuthLayout.jsx';
import { apiPost, saveAuthSession } from '../../services/api.js';

const Login = () => {
  const [formData, setFormData] = useState({ username: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const handleChange = (event) => {
    setFormData({ ...formData, [event.target.name]: event.target.value });
    setError('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');

    try {
      const data = await apiPost('/api/users/login', formData);
      saveAuthSession(data);
      navigate(data.user.role === 'ADMIN' || data.user.role === 'SUPERADMIN' ? '/admin' : '/', {
        replace: true,
      });
    } catch (requestError) {
      setError(requestError.message || 'Login failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Sign in to continue watching and keep your library in sync."
      footer={(
        <p>
          New to Zenova? <Link to="/register">Create an account</Link>
        </p>
      )}
    >
      {error ? <div className="zn-form-error" role="alert">{error}</div> : null}

      <form className="zn-auth-form" onSubmit={handleSubmit}>
        <label className="zn-field">
          <span>Username or email</span>
          <span className="zn-input-wrap">
            <User size={17} aria-hidden="true" />
            <input
              type="text"
              name="username"
              value={formData.username}
              onChange={handleChange}
              placeholder="Enter your username or email"
              autoComplete="username"
              required
            />
          </span>
        </label>

        <label className="zn-field">
          <span>Password</span>
          <span className="zn-input-wrap">
            <Lock size={17} aria-hidden="true" />
            <input
              type="password"
              name="password"
              value={formData.password}
              onChange={handleChange}
              placeholder="Enter your password"
              autoComplete="current-password"
              required
            />
          </span>
        </label>

        <button type="submit" className="zn-btn zn-btn-primary zn-btn-block" disabled={loading}>
          {loading ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </AuthLayout>
  );
};

export default Login;
