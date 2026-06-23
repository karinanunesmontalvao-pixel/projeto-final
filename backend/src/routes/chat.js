const express = require('express');
const router = express.Router();
const { getAvailableFiles, sendMessage } = require('../controllers/chatController');

router.get('/files', getAvailableFiles);
router.post('/', sendMessage);

module.exports = router;
