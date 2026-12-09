const jwt = require("jsonwebtoken");
const pool = require("../config/db");

const TOKEN_ALGORITHM = "HS256";
const TOKEN_ISSUER = "fortuna-sims";
const TOKEN_TTL = "8h";
const MIN_SECRET_LENGTH = 32;

const getSecret = () => {
  const secret = process.env.JWT_SECRET || "";
  return secret.length >= MIN_SECRET_LENGTH ? secret : null;
};

const signUserToken = (user) => {
  const secret = getSecret();
  if (!secret || !user || !Number.isInteger(Number(user.id))) {
    return null;
  }
  return jwt.sign({ sub: String(user.id) }, secret, {
    algorithm: TOKEN_ALGORITHM,
    issuer: TOKEN_ISSUER,
    expiresIn: TOKEN_TTL,
  });
};

const unauthorized = (res, message = "Your session has expired. Please sign in again.") =>
  res.status(401).json({ success: false, message });

const requireAuth = async (req, res, next) => {
  const secret = getSecret();
  if (!secret) {
    return res.status(503).json({
      success: false,
      message: "Sign-in tokens are not configured on the server.",
    });
  }

  const header = req.headers.authorization || "";
  const [scheme, token] = header.split(" ");
  if (scheme !== "Bearer" || !token) {
    return unauthorized(res, "Please sign in to continue.");
  }

  let payload;
  try {
    payload = jwt.verify(token, secret, {
      algorithms: [TOKEN_ALGORITHM],
      issuer: TOKEN_ISSUER,
    });
  } catch {
    return unauthorized(res);
  }

  const userId = Number(payload.sub);
  if (!Number.isInteger(userId) || userId <= 0) {
    return unauthorized(res);
  }

  try {
    const { rows } = await pool.query(
      `SELECT id, employee_id, name, email, role, department
       FROM user_master
       WHERE id = $1 AND COALESCE(status, 'Active') = 'Active'`,
      [userId]
    );
    if (!rows.length) {
      return unauthorized(res, "Your account is not active.");
    }
    req.user = rows[0];
    return next();
  } catch (error) {
    return next(error);
  }
};

const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return res.status(403).json({
      success: false,
      message: "You do not have permission for this action.",
    });
  }
  return next();
};

module.exports = {
  signUserToken,
  requireAuth,
  requireRole,
};
