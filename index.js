const express = require('express');
const cors = require('cors');
const mysql = require('mysql2');
const bcrypt = require('bcrypt');

const app = express();
const PORT = 5000;

app.use(cors());
app.use(express.json());

// 1. បង្កើតការតភ្ជាប់ទៅកាន់ XAMPP MySQL (Create connection to XAMPP MySQL)
const db = mysql.createPool({
    host: 'localhost',
    user: 'root',          // ឈ្មោះអ្នកប្រើប្រាស់លំនាំដើមរបស់ XAMPP
    password: '',          // ពាក្យសម្ងាត់លំនាំដើមរបស់ XAMPP គឺទទេ
    database: 'my_app_db', // កុំភ្លេចបង្កើត Database ឈ្មោះនេះក្នុង phpMyAdmin
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

// 2. បង្កើត Table ដោយស្វ័យប្រវត្តិ ប្រសិនបើមិនទាន់មាន (Auto-create tables if they don't exist)
db.getConnection((err, connection) => {
    if (err) {
        console.error('❌ Database connection failed:', err.message);
        return;
    }
    console.log('✅ Connected to XAMPP MySQL Successfully!');

    // បង្កើត Table users
    const createUsersTable = `
        CREATE TABLE IF NOT EXISTS users (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            email VARCHAR(255) NOT NULL UNIQUE,
            password VARCHAR(255) NOT NULL
        );
    `;

    // បង្កើត Table transactions
    const createTransactionsTable = `
        CREATE TABLE IF NOT EXISTS transactions (
            id INT AUTO_INCREMENT PRIMARY KEY,
            title VARCHAR(255) NOT NULL,
            amount DECIMAL(10, 2) NOT NULL,
            type VARCHAR(50) NOT NULL,
            category VARCHAR(100) NOT NULL,
            date VARCHAR(100) NOT NULL,
            email VARCHAR(255) NOT NULL
        );
    `;

    connection.query(createUsersTable);
    connection.query(createTransactionsTable, (err) => {
        connection.release(); // លែងការកាន់កាប់ Connection ត្រឡប់ទៅ Pool វិញ
        if (err) console.error('❌ Error creating tables:', err);
        else console.log('🔹 Database tables verified and ready.');
    });
});

// ៣. API REGISTER (Auto-login version)
app.post('/api/auth/register', (req, res) => {
    const { name, email, password } = req.body;

    if (!name || !email || !password) {
        return res.status(400).json({ message: "Please fill all fields!" });
    }

    // ពិនិត្យមើលថាតើមាន Email ហ្នឹងហើយឬនៅ
    db.query('SELECT * FROM users WHERE email = ?', [email], async (err, results) => {
        if (err) return res.status(500).json({ message: "Database error" });
        if (results.length > 0) {
            return res.status(400).json({ message: "Email already exists!" });
        }

        try {
            const hashedPassword = await bcrypt.hash(password, 10);

            db.query(
                'INSERT INTO users (name, email, password) VALUES (?, ?, ?)',
                [name, email, hashedPassword],
                (err, result) => {
                    if (err) return res.status(500).json({ message: "Insert error" });

                    // 🟢 INSTEAD OF JUST A MESSAGE: Send the user object back immediately
                    // This mimics a successful login response structure
                    return res.status(201).json({
                        message: "Account created and logged in successfully!",
                        user: { name: name, email: email }
                    });
                }
            );
        } catch (e) {
            return res.status(500).json({ message: "Server error" });
        }
    });
});

// ៤. API LOGIN
app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) {
        return res.status(400).json({ message: "Please fill all fields!" });
    }

    db.query('SELECT * FROM users WHERE email = ?', [email], async (err, results) => {
        if (err) return res.status(500).json({ message: "Database error" });
        if (results.length === 0) {
            return res.status(400).json({ message: "Invalid Email or Password!" });
        }

        const user = results[0];

        try {
            const isMatch = await bcrypt.compare(password, user.password);
            if (!isMatch) {
                return res.status(400).json({ message: "Invalid Email or Password!" });
            }
            return res.status(200).json({
                message: "Login successful!",
                user: { name: user.name, email: user.email }
            });
        } catch (e) {
            return res.status(500).json({ message: "Server error" });
        }
    });
});

// ៥. API GET TRANSACTIONS
app.get('/api/transactions', (req, res) => {
    const { email } = req.query;
    if (!email) return res.status(400).json({ error: "Email is required" });

    db.query('SELECT * FROM transactions WHERE email = ?', [email], (err, results) => {
        if (err) return res.status(500).send(err);
        res.json(results);
    });
});

// ៦. API POST TRANSACTION
app.post('/api/transactions', (req, res) => {
    const { title, amount, type, category, date, email } = req.body;

    db.query(
        'INSERT INTO transactions (title, amount, type, category, date, email) VALUES (?, ?, ?, ?, ?, ?)',
        [title, Number(amount), type, category, date, email],
        (err, result) => {
            if (err) return res.status(500).send(err);

            // បញ្ជូនទិន្នន័យដែលទើបតែបញ្ចូលត្រឡប់ទៅវិញ (ផ្ដល់ជូន id ថ្មី)
            res.status(201).json({ id: result.insertId, title, amount, type, category, date, email });
        }
    );
});

// ៧. API SYNC DATA
app.post('/api/transactions/sync', (req, res) => {
    const { email, transactions } = req.body;
    if (!email || !transactions || transactions.length === 0) {
        return res.status(400).json({ message: "Invalid sync data" });
    }

    // រៀបចំទិន្នន័យជា Array ពីរជាន់សម្រាប់ Bulk Insert ក្នុង MySQL
    const values = transactions.map(tx => [
        tx.title,
        Number(tx.amount),
        tx.type,
        tx.category,
        tx.date,
        email
    ]);

    const syncQuery = 'INSERT INTO transactions (title, amount, type, category, date, email) VALUES ?';

    db.query(syncQuery, [values], (err, result) => {
        if (err) return res.status(500).send(err);
        res.json({ success: true, message: "Synced successfully" });
    });
});

// ៨. API DELETE
app.delete('/api/transactions/:id', (req, res) => {
    const { id } = req.params;
    const { email } = req.query;

    db.query(
        'DELETE FROM transactions WHERE id = ? AND email = ?',
        [id, email],
        (err, result) => {
            if (err) return res.status(500).send(err);
            res.json({ message: "Transaction deleted successfully!" });
        }
    );
});

app.listen(PORT, () => {
    console.log(`🚀 MySQL Server is running on http://localhost:${PORT}`);
});