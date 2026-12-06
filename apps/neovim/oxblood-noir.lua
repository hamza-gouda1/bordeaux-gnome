-- Copyright (C) Hamza Gouda — Bordeaux Atelier Neovim (Oxblood-Noir)
vim.cmd('highlight clear')
if vim.fn.exists('syntax_on') == 1 then vim.cmd('syntax reset') end
vim.o.background = 'dark'
vim.g.colors_name = 'bordeaux-oxblood-noir'
local hi = function(g, o) vim.api.nvim_set_hl(0, g, o) end
hi('Normal', { fg = '#e6e4e2', bg = '#141315' })
hi('NormalFloat', { fg = '#f0eeed', bg = '#1f1d21' })
hi('FloatBorder', { fg = '#867e87', bg = '#1f1d21' })
hi('CursorLine', { bg = '#252328' })
hi('CursorLineNr', { fg = '#dec092', bold = true })
hi('LineNr', { fg = '#aeaab0' })
hi('Visual', { bg = '#3d2029' })
hi('Search', { fg = '#ffffff', bg = '#a82a3e' })
hi('StatusLine', { fg = '#f0eeed', bg = '#1a191c' })
hi('Comment', { fg = '#aeaab0', italic = true })
hi('String', { fg = '#1fa855' })
hi('Number', { fg = '#e2b06a' })
hi('Keyword', { fg = '#e07a86', bold = true })
hi('Function', { fg = '#8faad6' })
hi('Type', { fg = '#dec092' })
hi('Identifier', { fg = '#e6e4e2' })
hi('DiagnosticError', { fg = '#ff857d' })
hi('DiagnosticWarn', { fg = '#e5b46e' })
hi('DiagnosticOk', { fg = '#3dc479' })
vim.g.terminal_color_0 = '#3a3637'
vim.g.terminal_color_1 = '#e07a86'
vim.g.terminal_color_2 = '#1fa855'
vim.g.terminal_color_3 = '#e2b06a'
vim.g.terminal_color_4 = '#8faad6'
vim.g.terminal_color_5 = '#d99ac4'
vim.g.terminal_color_6 = '#7fc0bc'
vim.g.terminal_color_7 = '#e6deda'
vim.g.terminal_color_8 = '#918b90'
vim.g.terminal_color_9 = '#f0949c'
vim.g.terminal_color_10 = '#a6d6b8'
vim.g.terminal_color_11 = '#eec689'
vim.g.terminal_color_12 = '#a9bfe4'
vim.g.terminal_color_13 = '#e8b4d6'
vim.g.terminal_color_14 = '#99d3cf'
vim.g.terminal_color_15 = '#f5efec'
