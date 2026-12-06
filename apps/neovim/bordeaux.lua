-- Copyright (C) Hamza Gouda — Bordeaux Atelier Neovim (Bordeaux)
vim.cmd('highlight clear')
if vim.fn.exists('syntax_on') == 1 then vim.cmd('syntax reset') end
vim.o.background = 'dark'
vim.g.colors_name = 'bordeaux-bordeaux'
local hi = function(g, o) vim.api.nvim_set_hl(0, g, o) end
hi('Normal', { fg = '#efe7e9', bg = '#171214' })
hi('NormalFloat', { fg = '#f3ecee', bg = '#241d20' })
hi('FloatBorder', { fg = '#8e7e85', bg = '#241d20' })
hi('CursorLine', { bg = '#2b2327' })
hi('CursorLineNr', { fg = '#dfc79f', bold = true })
hi('LineNr', { fg = '#b5a8ac' })
hi('Visual', { bg = '#472330' })
hi('Search', { fg = '#fff5f6', bg = '#9e2a47' })
hi('StatusLine', { fg = '#f3ecee', bg = '#201a1d' })
hi('Comment', { fg = '#b5a8ac', italic = true })
hi('String', { fg = '#1fa855' })
hi('Number', { fg = '#e2b06a' })
hi('Keyword', { fg = '#e07a86', bold = true })
hi('Function', { fg = '#8faad6' })
hi('Type', { fg = '#dfc79f' })
hi('Identifier', { fg = '#efe7e9' })
hi('DiagnosticError', { fg = '#ff857d' })
hi('DiagnosticWarn', { fg = '#e5b46e' })
hi('DiagnosticOk', { fg = '#3dc479' })
vim.g.terminal_color_0 = '#3b3335'
vim.g.terminal_color_1 = '#e07a86'
vim.g.terminal_color_2 = '#1fa855'
vim.g.terminal_color_3 = '#e2b06a'
vim.g.terminal_color_4 = '#8faad6'
vim.g.terminal_color_5 = '#d99ac4'
vim.g.terminal_color_6 = '#7fc0bc'
vim.g.terminal_color_7 = '#e6deda'
vim.g.terminal_color_8 = '#969094'
vim.g.terminal_color_9 = '#f0949c'
vim.g.terminal_color_10 = '#a6d6b8'
vim.g.terminal_color_11 = '#eec689'
vim.g.terminal_color_12 = '#a9bfe4'
vim.g.terminal_color_13 = '#e8b4d6'
vim.g.terminal_color_14 = '#99d3cf'
vim.g.terminal_color_15 = '#f5efec'
