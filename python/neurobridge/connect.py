"""Connectivity, uncertainty and network measures."""
from math import erfc, sqrt
import numpy as np


def corr(z):
    """Pearson correlation between rows."""
    z = z - z.mean(1, keepdims=True)
    s = np.sqrt((z ** 2).sum(1, keepdims=True))
    z = np.divide(z, s, out=np.zeros_like(z), where=s > 1e-12)
    r = np.clip(z @ z.T, -1, 1)
    np.fill_diagonal(r, 1)
    return r


def cross_corr(a, b):
    n = lambda q: (lambda c: np.divide(c, np.sqrt((c ** 2).sum(1, keepdims=True)),
                   out=np.zeros_like(c), where=(c ** 2).sum(1, keepdims=True) > 1e-20))(q - q.mean(1, keepdims=True))
    return np.clip(n(a) @ n(b).T, -1, 1)


def ledoit_wolf(x):
    """Shrunk covariance of rows. Returns covariance and shrinkage amount."""
    x = x - x.mean(1, keepdims=True)
    p, n = x.shape
    s = x @ x.T / n
    mu = np.trace(s) / p
    d2 = ((s - mu * np.eye(p)) ** 2).sum()
    b2 = ((x ** 2) @ (x ** 2).T / n - s ** 2).sum() / n
    a = 0.0 if d2 == 0 else min(max(b2, 0) / d2, 1.0)
    return (1 - a) * s + a * mu * np.eye(p), a


def partial_corr(x):
    """Partial correlation from a Ledoit-Wolf shrunk covariance."""
    c, a = ledoit_wolf(x)
    k = np.linalg.inv(c)
    d = np.sqrt(np.diag(k))
    r = -k / np.outer(d, d)
    np.fill_diagonal(r, 1)
    return r, a


def independent(a, b=None):
    """How many independent samples stand behind each correlation between rows of a and b.

    a, b: strength of each slow wave (cosine) in each signal, [signals, waves], neighbours in frequency order.
    If every wave were equally strong, each would count as one sample. When a few dominate, as the slowest
    ones do in real scans, there are fewer: 1 / sum(share of power in a * share of power in b). One wave's power
    is a very noisy guess, so it's averaged with its neighbours first. That averaging is why a pair that really
    is correlated isn't mistaken for one with few samples.
    """
    k = np.arange(a.shape[1])
    near = np.exp(-0.5 * ((k[:, None] - k) / 3) ** 2)

    def shares(c):
        p = c ** 2 @ near.T / near.sum(1) + 1e-30      # a flat signal counts as even
        return p / p.sum(1, keepdims=True)
    s = shares(a)
    return 1 / (s @ (s if b is None else shares(b)).T)


def fisher_ci(r, n_eff, z=1.959964):
    e = np.arctanh(np.clip(r, -0.999999, 0.999999))
    s = z / np.sqrt(np.maximum(n_eff - 3, 1))
    return np.tanh(e - s), np.tanh(e + s)


def fisher_p(r, n_eff):
    e = np.abs(np.arctanh(np.clip(r, -0.999999, 0.999999))) * np.sqrt(np.maximum(n_eff - 3, 1))
    return np.vectorize(lambda v: erfc(v / sqrt(2)), otypes=[float])(e)


def fdr(p):
    """Benjamini-Hochberg adjusted p values."""
    f = p.ravel()
    o = np.argsort(f)
    q = f[o] * f.size / np.arange(1, f.size + 1)
    q = np.minimum(np.minimum.accumulate(q[::-1])[::-1], 1)
    out = np.empty_like(q)
    out[o] = q
    return out.reshape(p.shape)


def threshold(r, density):
    """Binary network of the strongest positive links at the given density."""
    n = len(r)
    i, j = np.triu_indices(n, 1)
    v = r[i, j]
    k = min(int(round(density * v.size)), int((v > 0).sum()))
    a = np.zeros((n, n))
    top = np.argsort(-v, kind="stable")[:k]
    a[i[top], j[top]] = a[j[top], i[top]] = 1
    return a


def graph(a):
    """Degree, clustering, betweenness, and global efficiency of a binary graph."""
    n = len(a)
    deg = a.sum(1)
    tri = ((a @ a) * a).sum(1)
    clust = np.divide(tri, deg * (deg - 1), out=np.zeros(n), where=deg > 1)
    # Brandes' betweenness, all sources at once
    dist = np.where(np.eye(n) > 0, 0, -1)
    sigma, front, levels = np.eye(n), np.eye(n), [np.eye(n) > 0]
    while True:
        nxt = (front @ a) * (dist < 0)
        if not nxt.any():
            break
        dist[nxt > 0] = len(levels)
        levels.append(nxt > 0)
        sigma += nxt
        front = nxt
    delta = np.zeros((n, n))
    for d in range(len(levels) - 1, 0, -1):
        w = np.where(levels[d], (1 + delta) / np.where(sigma > 0, sigma, 1), 0)
        delta += (w @ a) * sigma * levels[d - 1]
    np.fill_diagonal(delta, 0)
    btw = delta.sum(0) / max((n - 1) * (n - 2), 1)
    eff = np.where(dist > 0, 1 / np.maximum(dist, 1), 0).sum() / max(n * (n - 1), 1)
    return dict(degree=deg, clustering=clust, betweenness=btw, efficiency=float(eff))


def communities(a):
    """Louvain communities of a binary graph. Returns labels and modularity."""
    n0 = len(a)
    member = np.arange(n0)
    w = a.copy()
    m2 = a.sum()
    if m2 == 0:
        return np.zeros(n0, int), 0.0
    while True:
        n = len(w)
        k = w.sum(1)
        com = np.arange(n)
        tot = k.copy()
        moved_any = False
        for _ in range(50):
            moved = False
            for i in range(n):
                links = np.bincount(com, weights=w[i], minlength=n)
                links[com[i]] -= w[i, i]
                tot[com[i]] -= k[i]
                gain = links - k[i] * tot / m2
                best = int(np.argmax(gain))
                if gain[best] <= gain[com[i]] + 1e-10:
                    best = com[i]
                if best != com[i]:
                    moved = moved_any = True
                com[i] = best
                tot[best] += k[i]
            if not moved:
                break
        _, com = np.unique(com, return_inverse=True)
        member = com[member]
        if not moved_any:
            break
        g = np.eye(com.max() + 1)[com]
        w = g.T @ w @ g
    order = np.argsort(-np.bincount(member), kind="stable")
    member = np.argsort(order)[member]
    g = np.eye(member.max() + 1)[member]
    e = g.T @ a @ g / m2
    return member, float(np.trace(e) - (e.sum(1) ** 2).sum())
