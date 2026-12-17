import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Lock, Mail, User } from 'lucide-react';
import AuthLayout from '../../components/auth/AuthLayout.jsx';
import { apiPost } from '../../services/api.js';

const Register = () => {
  const [formData, setFormData] = useState({ username: '', email: '', password: '' });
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
      await apiPost('/api/users/register', formData);
      navigate('/login');
    } catch (requestError) {
      setError(requestError.message || 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Join Zenova to save anime, track episodes and pick up where you left off."
      footer={(
        <p>
          Already have an account? <Link to="/login">Sign in</Link>
        </p>
      )}
    >
      {error ? <div className="zn-form-error" role="alert">{error}</div> : null}

      <form className="zn-auth-form" onSubmit={handleSubmit}>
        <label className="zn-field">
          <span>Username</span>
          <span className="zn-input-wrap">
            <User size={17} aria-hidden="true" />
            <input
              type="text"
              name="username"
              value={formData.username}
              onChange={handleChange}
              placeholder="Choose a username"
              autoComplete="username"
              required
            />
          </span>
        </label>

        <label className="zn-field">
          <span>Email</span>
          <span className="zn-input-wrap">
            <Mail size={17} aria-hidden="true" />
            <input
              type="email"
              name="email"
              value={formData.email}
              onChange={handleChange}
              placeholder="Enter your email"
              autoComplete="email"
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
              placeholder="Create a password"
              autoComplete="new-password"
              required
            />
          </span>
        </label>

        <button type="submit" className="zn-btn zn-btn-primary zn-btn-block" disabled={loading}>
          {loading ? 'Creating account…' : 'Create account'}
        </button>
      </form>
    </AuthLayout>
  );
};

export default Register;
