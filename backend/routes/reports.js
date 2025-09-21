// routes/reports.js - Reports routes for analytics and insights
const express = require('express');
const router = express.Router();

// Get comprehensive financial report for a specific user
router.get('/reports/:userId', (req, res) => {
    const userId = parseInt(req.params.userId);
    const db = req.app.locals.db;
    
    if (!userId || isNaN(userId) || userId <= 0) {
        return res.status(400).json({ 
            success: false, 
            error: 'Invalid user ID. Must be a positive integer.' 
        });
    }

    console.log(`Fetching reports data for user ID: ${userId}`);

    // First verify user exists
    db.query('SELECT id, name, email FROM users WHERE id = ?', [userId], (err, userResults) => {
        if (err) {
            console.error('User check error:', err);
            return res.status(500).json({ 
                success: false, 
                error: 'Database error during user verification' 
            });
        }

        if (userResults.length === 0) {
            return res.status(404).json({ 
                success: false, 
                error: `User with ID ${userId} not found` 
            });
        }

        const userData = userResults[0];
        console.log(`Found user: ${userData.name} (ID: ${userData.id})`);

        // Monthly summary for last 12 months
        const monthlyQuery = `
            SELECT 
                YEAR(date) as year,
                MONTH(date) as month,
                MONTHNAME(date) as month_name,
                type,
                COALESCE(SUM(amount), 0) as total
            FROM transactions 
            WHERE user_id = ? 
            AND date >= DATE_SUB(CURDATE(), INTERVAL 12 MONTH)
            GROUP BY YEAR(date), MONTH(date), MONTHNAME(date), type
            ORDER BY year, month
        `;

        // Category-wise expenses for current year
        const categoryQuery = `
            SELECT 
                category,
                COALESCE(SUM(amount), 0) as total,
                COUNT(*) as transaction_count,
                AVG(amount) as average_amount
            FROM transactions 
            WHERE user_id = ? AND type = 'expense' 
            AND YEAR(date) = YEAR(CURDATE())
            GROUP BY category 
            ORDER BY total DESC
        `;

        // Income sources for current year
        const incomeQuery = `
            SELECT 
                category,
                COALESCE(SUM(amount), 0) as total,
                COUNT(*) as transaction_count,
                AVG(amount) as average_amount
            FROM transactions 
            WHERE user_id = ? AND type = 'income' 
            AND YEAR(date) = YEAR(CURDATE())
            GROUP BY category 
            ORDER BY total DESC
        `;

        // Yearly comparison (current vs previous year)
        const yearlyComparisonQuery = `
            SELECT 
                YEAR(date) as year,
                type,
                COALESCE(SUM(amount), 0) as total
            FROM transactions 
            WHERE user_id = ? 
            AND YEAR(date) IN (YEAR(CURDATE()), YEAR(CURDATE()) - 1)
            GROUP BY YEAR(date), type
            ORDER BY year, type
        `;

        // Daily spending pattern (last 30 days)
        const dailyPatternQuery = `
            SELECT 
                DATE(date) as transaction_date,
                type,
                COALESCE(SUM(amount), 0) as total
            FROM transactions 
            WHERE user_id = ? 
            AND date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
            GROUP BY DATE(date), type
            ORDER BY transaction_date
        `;

        // Top spending days
        const topSpendingQuery = `
            SELECT 
                DATE(date) as transaction_date,
                COALESCE(SUM(amount), 0) as total_spent
            FROM transactions 
            WHERE user_id = ? AND type = 'expense' 
            AND date >= DATE_SUB(CURDATE(), INTERVAL 90 DAY)
            GROUP BY DATE(date)
            ORDER BY total_spent DESC
            LIMIT 10
        `;

        // Execute all queries
        let completedQueries = 0;
        const totalQueries = 6;
        let results = {};
        let hasError = false;

        const checkComplete = () => {
            completedQueries++;
            if (completedQueries === totalQueries && !hasError) {
                // Process monthly data
                const monthlyData = processMonthlyData(results.monthly);
                
                // Process yearly comparison
                const yearlyComparison = processYearlyComparison(results.yearly);
                
                // Process daily pattern
                const dailyPattern = processDailyPattern(results.daily);

                const responseData = {
                    success: true,
                    data: {
                        user: userData,
                        monthlyTrends: monthlyData,
                        expensesByCategory: results.categories || [],
                        incomeBySource: results.income || [],
                        yearlyComparison: yearlyComparison,
                        dailyPattern: dailyPattern,
                        topSpendingDays: results.topSpending || [],
                        generatedAt: new Date().toISOString()
                    }
                };

                console.log(`Reports data compiled for user ${userId}`);
                res.json(responseData);
            }
        };

        const handleError = (error, queryName) => {
            if (!hasError) {
                hasError = true;
                console.error(`${queryName} error for user ${userId}:`, error);
                res.status(500).json({ 
                    success: false, 
                    error: `Database error in ${queryName}` 
                });
            }
        };

        // Execute monthly query
        db.query(monthlyQuery, [userId], (err, monthlyResult) => {
            if (err) return handleError(err, 'monthly trends query');
            results.monthly = monthlyResult;
            checkComplete();
        });

        // Execute category query
        db.query(categoryQuery, [userId], (err, categoryResult) => {
            if (err) return handleError(err, 'category breakdown query');
            results.categories = categoryResult;
            checkComplete();
        });

        // Execute income query
        db.query(incomeQuery, [userId], (err, incomeResult) => {
            if (err) return handleError(err, 'income sources query');
            results.income = incomeResult;
            checkComplete();
        });

        // Execute yearly comparison query
        db.query(yearlyComparisonQuery, [userId], (err, yearlyResult) => {
            if (err) return handleError(err, 'yearly comparison query');
            results.yearly = yearlyResult;
            checkComplete();
        });

        // Execute daily pattern query
        db.query(dailyPatternQuery, [userId], (err, dailyResult) => {
            if (err) return handleError(err, 'daily pattern query');
            results.daily = dailyResult;
            checkComplete();
        });

        // Execute top spending query
        db.query(topSpendingQuery, [userId], (err, topSpendingResult) => {
            if (err) return handleError(err, 'top spending query');
            results.topSpending = topSpendingResult;
            checkComplete();
        });
    });
});

// Helper function to process monthly data
function processMonthlyData(rawData) {
    const monthlyMap = {};
    
    rawData.forEach(row => {
        const key = `${row.year}-${row.month}`;
        if (!monthlyMap[key]) {
            monthlyMap[key] = {
                year: row.year,
                month: row.month,
                month_name: row.month_name,
                income: 0,
                expense: 0,
                savings: 0,
                savingsRate: 0
            };
        }
        monthlyMap[key][row.type] = parseFloat(row.total);
    });

    // Calculate savings and savings rate
    Object.keys(monthlyMap).forEach(key => {
        const data = monthlyMap[key];
        data.savings = data.income - data.expense;
        data.savingsRate = data.income > 0 ? ((data.savings / data.income) * 100).toFixed(1) : 0;
    });

    return Object.values(monthlyMap);
}

// Helper function to process yearly comparison
function processYearlyComparison(rawData) {
    const yearlyMap = {};
    
    rawData.forEach(row => {
        if (!yearlyMap[row.year]) {
            yearlyMap[row.year] = {
                year: row.year,
                income: 0,
                expense: 0
            };
        }
        yearlyMap[row.year][row.type] = parseFloat(row.total);
    });

    return Object.values(yearlyMap);
}

// Helper function to process daily pattern
function processDailyPattern(rawData) {
    const dailyMap = {};
    
    rawData.forEach(row => {
        const dateStr = row.transaction_date.toISOString().split('T')[0];
        if (!dailyMap[dateStr]) {
            dailyMap[dateStr] = {
                date: dateStr,
                income: 0,
                expense: 0,
                net: 0
            };
        }
        dailyMap[dateStr][row.type] = parseFloat(row.total);
    });

    // Calculate net for each day
    Object.keys(dailyMap).forEach(date => {
        const data = dailyMap[date];
        data.net = data.income - data.expense;
    });

    return Object.values(dailyMap).sort((a, b) => new Date(a.date) - new Date(b.date));
}

// Get spending insights and analytics
router.get('/insights/:userId', (req, res) => {
    const userId = parseInt(req.params.userId);
    const db = req.app.locals.db;
    
    if (!userId || isNaN(userId) || userId <= 0) {
        return res.status(400).json({ 
            success: false, 
            error: 'Invalid user ID' 
        });
    }

    // Get various insights
    const currentMonth = new Date().getMonth() + 1;
    const currentYear = new Date().getFullYear();
    const previousMonth = currentMonth === 1 ? 12 : currentMonth - 1;
    const previousMonthYear = currentMonth === 1 ? currentYear - 1 : currentYear;

    // Current vs previous month comparison
    const monthComparisonQuery = `
        SELECT 
            CASE 
                WHEN MONTH(date) = ? AND YEAR(date) = ? THEN 'current'
                WHEN MONTH(date) = ? AND YEAR(date) = ? THEN 'previous'
            END as period,
            type,
            COALESCE(SUM(amount), 0) as total
        FROM transactions 
        WHERE user_id = ? 
        AND ((MONTH(date) = ? AND YEAR(date) = ?) OR (MONTH(date) = ? AND YEAR(date) = ?))
        GROUP BY period, type
    `;

    // Average daily spending
    const avgSpendingQuery = `
        SELECT 
            AVG(daily_expense) as avg_daily_spending,
            MAX(daily_expense) as max_daily_spending,
            MIN(daily_expense) as min_daily_spending
        FROM (
            SELECT DATE(date) as transaction_date, SUM(amount) as daily_expense
            FROM transactions 
            WHERE user_id = ? AND type = 'expense' 
            AND date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
            GROUP BY DATE(date)
        ) daily_totals
    `;

    // Category trends (growing/declining)
    const categoryTrendsQuery = `
        SELECT 
            category,
            SUM(CASE WHEN date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY) THEN amount ELSE 0 END) as recent_30_days,
            SUM(CASE WHEN date >= DATE_SUB(CURDATE(), INTERVAL 60 DAY) AND date < DATE_SUB(CURDATE(), INTERVAL 30 DAY) THEN amount ELSE 0 END) as previous_30_days
        FROM transactions 
        WHERE user_id = ? AND type = 'expense' 
        AND date >= DATE_SUB(CURDATE(), INTERVAL 60 DAY)
        GROUP BY category
        HAVING recent_30_days > 0 OR previous_30_days > 0
    `;

    let completedQueries = 0;
    const totalQueries = 3;
    let results = {};
    let hasError = false;

    const checkComplete = () => {
        completedQueries++;
        if (completedQueries === totalQueries && !hasError) {
            // Process insights
            const monthComparison = processMonthComparison(results.monthComparison);
            const spendingInsights = processSpendingInsights(results.avgSpending);
            const categoryTrends = processCategoryTrends(results.categoryTrends);

            res.json({
                success: true,
                data: {
                    monthComparison: monthComparison,
                    spendingInsights: spendingInsights,
                    categoryTrends: categoryTrends,
                    generatedAt: new Date().toISOString()
                }
            });
        }
    };

    const handleError = (error, queryName) => {
        if (!hasError) {
            hasError = true;
            console.error(`${queryName} error:`, error);
            res.status(500).json({ 
                success: false, 
                error: `Database error in ${queryName}` 
            });
        }
    };

    // Execute queries
    db.query(monthComparisonQuery, [currentMonth, currentYear, previousMonth, previousMonthYear, userId, currentMonth, currentYear, previousMonth, previousMonthYear], (err, result) => {
        if (err) return handleError(err, 'month comparison');
        results.monthComparison = result;
        checkComplete();
    });

    db.query(avgSpendingQuery, [userId], (err, result) => {
        if (err) return handleError(err, 'average spending');
        results.avgSpending = result[0];
        checkComplete();
    });

    db.query(categoryTrendsQuery, [userId], (err, result) => {
        if (err) return handleError(err, 'category trends');
        results.categoryTrends = result;
        checkComplete();
    });
});

// Helper functions for insights processing
function processMonthComparison(rawData) {
    const comparison = {
        current: { income: 0, expense: 0 },
        previous: { income: 0, expense: 0 }
    };

    rawData.forEach(row => {
        if (row.period) {
            comparison[row.period][row.type] = parseFloat(row.total);
        }
    });

    // Calculate percentage changes
    const incomeChange = comparison.previous.income > 0 
        ? (((comparison.current.income - comparison.previous.income) / comparison.previous.income) * 100).toFixed(1)
        : 0;
    
    const expenseChange = comparison.previous.expense > 0 
        ? (((comparison.current.expense - comparison.previous.expense) / comparison.previous.expense) * 100).toFixed(1)
        : 0;

    return {
        ...comparison,
        incomeChange: parseFloat(incomeChange),
        expenseChange: parseFloat(expenseChange)
    };
}

function processSpendingInsights(avgData) {
    return {
        avgDailySpending: parseFloat(avgData?.avg_daily_spending) || 0,
        maxDailySpending: parseFloat(avgData?.max_daily_spending) || 0,
        minDailySpending: parseFloat(avgData?.min_daily_spending) || 0
    };
}

function processCategoryTrends(rawData) {
    return rawData.map(row => {
        const recent = parseFloat(row.recent_30_days) || 0;
        const previous = parseFloat(row.previous_30_days) || 0;
        const change = previous > 0 ? (((recent - previous) / previous) * 100).toFixed(1) : 0;
        
        return {
            category: row.category,
            recent30Days: recent,
            previous30Days: previous,
            changePercent: parseFloat(change),
            trend: change > 10 ? 'increasing' : change < -10 ? 'decreasing' : 'stable'
        };
    }).sort((a, b) => Math.abs(b.changePercent) - Math.abs(a.changePercent));
}

// Export financial data (CSV format)
router.get('/export/:userId', (req, res) => {
    const userId = parseInt(req.params.userId);
    const db = req.app.locals.db;
    const format = req.query.format || 'csv';
    const startDate = req.query.start_date;
    const endDate = req.query.end_date;
    
    if (!userId || isNaN(userId) || userId <= 0) {
        return res.status(400).json({ 
            success: false, 
            error: 'Invalid user ID' 
        });
    }

    let exportQuery = `
        SELECT 
            DATE_FORMAT(date, '%Y-%m-%d') as transaction_date,
            type,
            category,
            amount,
            notes,
            DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') as created_at
        FROM transactions 
        WHERE user_id = ?
    `;

    const queryParams = [userId];

    if (startDate) {
        exportQuery += ' AND date >= ?';
        queryParams.push(startDate);
    }

    if (endDate) {
        exportQuery += ' AND date <= ?';
        queryParams.push(endDate);
    }

    exportQuery += ' ORDER BY date DESC, created_at DESC';

    db.query(exportQuery, queryParams, (err, results) => {
        if (err) {
            console.error('Export query error:', err);
            return res.status(500).json({ 
                success: false, 
                error: 'Database error during export' 
            });
        }

        if (format === 'csv') {
            // Generate CSV
            let csv = 'Date,Type,Category,Amount,Notes,Created At\n';
            results.forEach(row => {
                csv += `${row.transaction_date},${row.type},${row.category},${row.amount},"${row.notes || ''}",${row.created_at}\n`;
            });

            res.setHeader('Content-Type', 'text/csv');
            res.setHeader('Content-Disposition', `attachment; filename="financial_data_${userId}_${new Date().toISOString().split('T')[0]}.csv"`);
            res.send(csv);
        } else {
            // Return JSON
            res.json({
                success: true,
                data: results,
                count: results.length
            });
        }
    });
});

module.exports = router;